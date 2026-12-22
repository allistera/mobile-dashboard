import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { securityAlert } from "./alerts.js";

describe("securityAlert", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps an alarm apart from zone alerts and sounds every time", async () => {
    const shown = [];
    class FakeNotification {
      static permission = "granted";
      constructor(title, options) {
        shown.push({ title, ...options });
      }
    }
    vi.stubGlobal("Notification", FakeNotification);
    vi.stubGlobal("window", { Notification: FakeNotification });
    vi.stubGlobal("navigator", {});
    await securityAlert("zones_front_door", "Front Door open", "Armed.");
    await securityAlert("alarm", "Alarm triggered", "Triggered.");
    expect(shown.map(({ tag, renotify }) => ({ tag, renotify }))).toEqual([
      { tag: "security-zones_front_door", renotify: true },
      { tag: "security-alarm", renotify: true },
    ]);
  });
});
