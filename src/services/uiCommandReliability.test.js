import { describe, expect, it, vi } from "vite-plus/test";
import { createOptimisticCommandRunner } from "./uiCommandReliability.js";

function deferred() {
  let reject;
  let resolve;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

describe("optimistic command reliability", () => {
  it("restores optimistic state and reports a cancelled command", async () => {
    let value = "new";
    let error = "old error";
    const rollback = vi.fn(() => {
      value = "old";
    });
    const run = createOptimisticCommandRunner((message) => {
      error = message;
    });

    await run({
      keys: ["light.kitchen"],
      execute: async () => ({ cancelled: true }),
      rollback,
      cancellationMessage: "Kitchen command cancelled.",
      failureMessage: "Kitchen command failed.",
    });

    expect(value).toBe("old");
    expect(error).toBe("Kitchen command cancelled.");
    expect(rollback).toHaveBeenCalledOnce();
  });

  it("restores optimistic state and reports a rejected command", async () => {
    let value = "new";
    let error = "";
    const run = createOptimisticCommandRunner((message) => {
      error = message;
    });

    const result = await run({
      keys: ["automation.arrive_home"],
      execute: async () => {
        throw new Error("Home Assistant is offline.");
      },
      rollback: () => {
        value = "old";
      },
      failureMessage: "Automation command failed.",
    });

    expect(value).toBe("old");
    expect(error).toBe("Home Assistant is offline.");
    expect(result).toEqual({ error: "Home Assistant is offline." });
  });

  it("does not let an older failure overwrite a newer intent", async () => {
    let value = "first";
    let error = "";
    const first = deferred();
    const second = deferred();
    const run = createOptimisticCommandRunner((message) => {
      error = message;
    });

    const firstCommand = run({
      keys: ["light.kitchen"],
      execute: () => first.promise,
      rollback: () => {
        value = "initial";
      },
      failureMessage: "First command failed.",
    });
    value = "second";
    const secondCommand = run({
      keys: ["light.kitchen"],
      execute: () => second.promise,
      rollback: () => {
        value = "first";
      },
      failureMessage: "Second command failed.",
    });

    second.resolve({ ok: true });
    await secondCommand;
    first.reject(new Error("Stale failure"));
    await firstCommand;

    expect(value).toBe("second");
    expect(error).toBe("");
  });

  it("restores the last accepted value when several writes in a row fail", async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      let value = 50;
      const writes = [deferred(), deferred()];
      const run = createOptimisticCommandRunner(() => {});
      const commands = [80, 20].map((next, index) => {
        const previous = value;
        value = next;
        return run({
          keys: ["light.kitchen"],
          execute: () => writes[index].promise,
          rollback: () => {
            value = previous;
          },
        });
      });
      for (const index of order) {
        writes[index].reject(new Error("offline"));
        await commands[index];
      }
      expect(value).toBe(50);
    }
  });

  it("falls back to an earlier write that Home Assistant accepted", async () => {
    let value = 50;
    const run = createOptimisticCommandRunner(() => {});
    value = 80;
    await run({
      keys: ["light.kitchen"],
      execute: async () => [],
      rollback: () => {
        value = 50;
      },
    });
    value = 20;
    await run({
      keys: ["light.kitchen"],
      execute: () => Promise.reject(new Error("offline")),
      rollback: () => {
        value = 80;
      },
    });
    expect(value).toBe(80);
  });

  it("rolls back only resources that have not received newer intent", async () => {
    const values = { primary: "off", secondary: "off" };
    let error = "";
    const allOff = deferred();
    const newerPrimary = deferred();
    const run = createOptimisticCommandRunner((message) => {
      error = message;
    });

    const allOffCommand = run({
      keys: ["light.primary", "light.secondary"],
      execute: () => allOff.promise,
      rollback: (latestKeys) => {
        if (latestKeys.has("light.primary")) values.primary = "on";
        if (latestKeys.has("light.secondary")) values.secondary = "on";
      },
      failureMessage: "All off failed.",
    });
    values.primary = "dimmed";
    const primaryCommand = run({
      keys: ["light.primary"],
      execute: () => newerPrimary.promise,
      rollback: () => {
        values.primary = "off";
      },
      failureMessage: "Dim failed.",
    });

    newerPrimary.resolve({ ok: true });
    await primaryCommand;
    allOff.reject(new Error("All off failed."));
    await allOffCommand;

    expect(values).toEqual({ primary: "dimmed", secondary: "on" });
    expect(error).toBe("All off failed.");
  });
});
