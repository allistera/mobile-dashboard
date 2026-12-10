import { describe, expect, it, vi } from "vite-plus/test";
import { usePointerDrag } from "./usePointerDrag.js";

/* Minimal element: records listeners so tests can dispatch pointer events. */
function fakeElement() {
  const listeners = {};
  return {
    listeners,
    setPointerCapture: vi.fn(),
    addEventListener: (type, fn) => {
      (listeners[type] ??= new Set()).add(fn);
    },
    removeEventListener: (type, fn) => listeners[type]?.delete(fn),
    dispatch(type, event) {
      for (const fn of listeners[type] ?? []) fn(event);
    },
  };
}

const down = (el, pointerId = 1, button = 0) => ({ currentTarget: el, pointerId, button });

describe("usePointerDrag", () => {
  it("tracks moves and commits once on release, then detaches", () => {
    const el = fakeElement();
    const startDrag = usePointerDrag();
    const move = vi.fn();
    const end = vi.fn();
    const cancel = vi.fn();

    expect(startDrag(down(el), { move, end, cancel })).toBe(true);
    expect(el.setPointerCapture).toHaveBeenCalledWith(1);
    el.dispatch("pointermove", { pointerId: 1 });
    el.dispatch("pointermove", { pointerId: 1 });
    el.dispatch("pointerup", { pointerId: 1 });
    el.dispatch("pointermove", { pointerId: 1 }); // after release: ignored

    expect(move).toHaveBeenCalledTimes(2);
    expect(end).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
    expect(el.listeners.pointermove.size).toBe(0);
  });

  it("ignores other pointers and a second drag while one is active", () => {
    const el = fakeElement();
    const startDrag = usePointerDrag();
    const move = vi.fn();
    const end = vi.fn();

    startDrag(down(el, 1), { move, end });
    expect(startDrag(down(el, 2), { move, end })).toBe(false);
    el.dispatch("pointermove", { pointerId: 2 });
    el.dispatch("pointerup", { pointerId: 2 });
    expect(move).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();

    el.dispatch("pointerup", { pointerId: 1 });
    expect(end).toHaveBeenCalledOnce();
  });

  it("does not start from a secondary mouse button", () => {
    const startDrag = usePointerDrag();
    expect(startDrag(down(fakeElement(), 1, 2), { end: vi.fn() })).toBe(false);
  });

  it("calls cancel, not end, when the browser cancels the gesture", () => {
    const el = fakeElement();
    const startDrag = usePointerDrag();
    const end = vi.fn();
    const cancel = vi.fn();
    startDrag(down(el), { end, cancel });
    el.dispatch("pointercancel", { pointerId: 1 });
    expect(cancel).toHaveBeenCalledOnce();
    expect(end).not.toHaveBeenCalled();
  });
});
