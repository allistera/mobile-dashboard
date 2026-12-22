import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createEditGuard } from "./editGuard.js";

describe("createEditGuard", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("accepts readings when nothing was edited", () => {
    const reread = vi.fn();
    expect(createEditGuard(6000).blocks("a", reread)).toBe(false);
    vi.advanceTimersByTime(10000);
    expect(reread).not.toHaveBeenCalled();
  });

  it("re-reads once after the window when readings were ignored", () => {
    const guard = createEditGuard(6000);
    const reread = vi.fn();
    guard.touch("a");
    vi.advanceTimersByTime(1000);
    expect(guard.blocks("a", reread)).toBe(true);
    expect(guard.blocks("a", reread)).toBe(true);
    expect(guard.blocks("b", reread)).toBe(false);
    vi.advanceTimersByTime(4999);
    expect(reread).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(guard.blocks("a", reread)).toBe(false);
  });

  it("accepts readings again once cleared, and drops booked reads on dispose", () => {
    const guard = createEditGuard(6000);
    const reread = vi.fn();
    guard.touch("a");
    guard.blocks("a", reread);
    guard.clear("a");
    expect(guard.blocks("a", reread)).toBe(false);
    guard.dispose();
    vi.advanceTimersByTime(10000);
    expect(reread).not.toHaveBeenCalled();
  });
});
