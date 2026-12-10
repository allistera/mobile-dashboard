import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  applyUpdate,
  dismissUpdate,
  offerUpdate,
  scheduleUpdateChecks,
  updateAvailable,
} from "./appUpdate.js";

afterEach(() => {
  dismissUpdate();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("app update prompt", () => {
  it("shows the banner and activates the waiting worker only when asked", () => {
    const activate = vi.fn();
    offerUpdate(activate);
    expect(updateAvailable.value).toBe(true);
    expect(activate).not.toHaveBeenCalled();

    applyUpdate();
    expect(activate).toHaveBeenCalledOnce();
    expect(updateAvailable.value).toBe(false);
  });

  it("dismissing hides the banner without reloading", () => {
    const activate = vi.fn();
    offerUpdate(activate);
    dismissUpdate();
    expect(updateAvailable.value).toBe(false);
    expect(activate).not.toHaveBeenCalled();
  });
});

describe("periodic update checks", () => {
  function stubPage({ visible = true, online = true } = {}) {
    vi.stubGlobal("document", { visibilityState: visible ? "visible" : "hidden" });
    vi.stubGlobal("navigator", { onLine: online });
  }

  it("checks for a new service worker on each interval while visible and online", () => {
    vi.useFakeTimers();
    stubPage();
    const registration = { update: vi.fn(() => Promise.resolve()) };
    const stop = scheduleUpdateChecks(registration, 1000);

    vi.advanceTimersByTime(3000);
    expect(registration.update).toHaveBeenCalledTimes(3);

    stop();
    vi.advanceTimersByTime(3000);
    expect(registration.update).toHaveBeenCalledTimes(3);
  });

  it("skips checks while hidden or offline", () => {
    vi.useFakeTimers();
    const registration = { update: vi.fn(() => Promise.resolve()) };
    const stop = scheduleUpdateChecks(registration, 1000);

    stubPage({ visible: false });
    vi.advanceTimersByTime(1000);
    stubPage({ online: false });
    vi.advanceTimersByTime(1000);
    expect(registration.update).not.toHaveBeenCalled();
    stop();
  });

  it("is a no-op without a registration", () => {
    expect(() => scheduleUpdateChecks(undefined)()).not.toThrow();
  });
});
