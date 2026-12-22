import { describe, expect, it } from "vite-plus/test";
import { applyCompressedEvent } from "./compressedStates.js";

describe("applyCompressedEvent", () => {
  it("expands added entities, then applies changes and removals", () => {
    const states = new Map();
    expect(
      applyCompressedEvent(states, {
        a: {
          "light.a": { s: "on", a: { brightness: 10, effect: "x" }, c: "id", lc: 1767261600 },
          "light.b": { s: "off", a: {}, c: "id", lc: 1767261600, lu: 1767261605.5 },
        },
      }),
    ).toEqual(["light.a", "light.b"]);
    expect(states.get("light.a")).toEqual({
      entity_id: "light.a",
      state: "on",
      attributes: { brightness: 10, effect: "x" },
      last_changed: "2026-01-01T10:00:00.000Z",
      last_updated: "2026-01-01T10:00:00.000Z",
    });
    expect(states.get("light.b").last_updated).toBe("2026-01-01T10:00:05.500Z");

    // attributes only: the state and last_changed stay as they were
    expect(
      applyCompressedEvent(states, {
        c: {
          "light.a": { "+": { a: { brightness: 20 }, lu: 1767261610 }, "-": { a: ["effect"] } },
        },
      }),
    ).toEqual(["light.a"]);
    expect(states.get("light.a")).toEqual({
      entity_id: "light.a",
      state: "on",
      attributes: { brightness: 20 },
      last_changed: "2026-01-01T10:00:00.000Z",
      last_updated: "2026-01-01T10:00:10.000Z",
    });

    applyCompressedEvent(states, { c: { "light.a": { "+": { s: "off", lc: 1767261620 } } } });
    expect(states.get("light.a")).toMatchObject({
      state: "off",
      last_changed: "2026-01-01T10:00:20.000Z",
      last_updated: "2026-01-01T10:00:20.000Z",
    });

    expect(applyCompressedEvent(states, { r: ["light.b"] })).toEqual([]);
    expect([...states.keys()]).toEqual(["light.a"]);
  });

  it("ignores a change to an entity it was never told about", () => {
    const states = new Map();
    expect(applyCompressedEvent(states, { c: { "light.x": { "+": { s: "on" } } } })).toEqual([]);
    expect(states.size).toBe(0);
  });
});
