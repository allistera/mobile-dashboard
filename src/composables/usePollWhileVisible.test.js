import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createVisiblePoller } from "./usePollWhileVisible.js";

describe("createVisiblePoller", () => {
  let doc;
  let visibilityHandler;

  beforeEach(() => {
    vi.useFakeTimers();
    visibilityHandler = null;
    doc = {
      visibilityState: "visible",
      addEventListener: (type, fn) => {
        if (type === "visibilitychange") visibilityHandler = fn;
      },
      removeEventListener: (type, fn) => {
        if (type === "visibilitychange" && visibilityHandler === fn) visibilityHandler = null;
      },
    };
    vi.stubGlobal("document", doc);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("refreshes on start and every interval while visible", () => {
    const refresh = vi.fn();
    const poller = createVisiblePoller(refresh, 30000);
    poller.start();
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(90000);
    expect(refresh).toHaveBeenCalledTimes(4);
    poller.stop();
    vi.advanceTimersByTime(90000);
    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it("defers the first refresh when mounted in a background tab", () => {
    doc.visibilityState = "hidden";
    const refresh = vi.fn();
    const poller = createVisiblePoller(refresh, 30000);
    poller.start();
    vi.advanceTimersByTime(60000);
    expect(refresh).not.toHaveBeenCalled();
    doc.visibilityState = "visible";
    visibilityHandler();
    expect(refresh).toHaveBeenCalledTimes(1);
    poller.stop();
  });

  it("pauses while hidden and refreshes at once on return", () => {
    const refresh = vi.fn();
    createVisiblePoller(refresh, 30000).start();
    doc.visibilityState = "hidden";
    vi.advanceTimersByTime(120000);
    expect(refresh).toHaveBeenCalledTimes(1);
    doc.visibilityState = "visible";
    visibilityHandler();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("only reconciles every liveMs while the socket is live", () => {
    const refresh = vi.fn();
    let live = true;
    createVisiblePoller(refresh, 30000, { liveMs: 300000, live: () => live }).start();

    vi.advanceTimersByTime(270000); // 9 ticks, all inside the live window
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30000); // 5 min since the last run
    expect(refresh).toHaveBeenCalledTimes(2);

    live = false; // socket dropped: back to every 30s
    vi.advanceTimersByTime(60000);
    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it("ignores liveMs for views that don't opt in", () => {
    const refresh = vi.fn();
    createVisiblePoller(refresh, 30000, { live: () => true }).start();
    vi.advanceTimersByTime(60000);
    expect(refresh).toHaveBeenCalledTimes(3);
  });
});
