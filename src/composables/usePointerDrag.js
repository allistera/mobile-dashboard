import { getCurrentInstance, onBeforeUnmount } from "vue";

/* One pointer drag at a time, started from a pointerdown handler:
   `const startDrag = usePointerDrag();` then, in onPointerdown,
   `startDrag(event, { move, end, cancel })`.

   - Only the primary button / first finger starts a drag, and only one runs
     at a time; moves and releases from other pointers are ignored.
   - `move(e)` runs for each move, `end(e)` on release (commit),
     `cancel()` on pointercancel (the browser took the gesture) or when the
     component unmounts mid-drag (navigated away), so an uncommitted preview
     is reverted instead of left behind. `cancel` defaults to `end`.
   - The element captures the pointer, so the drag keeps tracking outside it.

   Returns true when the drag started. */
export function usePointerDrag() {
  let active = null;

  const detach = () => {
    if (!active) return;
    const { el, onMove, onUp, onCancel } = active;
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onCancel);
    active = null;
  };

  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      const cancel = active?.cancel;
      detach();
      cancel?.();
    });
  }

  return function startDrag(event, { move, end, cancel = end }) {
    if (active || event.button !== 0) return false;
    const el = event.currentTarget;
    const { pointerId } = event;
    const onMove = (e) => {
      if (e.pointerId === pointerId) move?.(e);
    };
    const finish = (handler) => (e) => {
      if (e.pointerId !== pointerId) return;
      detach();
      handler?.(e);
    };
    const onUp = finish(end);
    const onCancel = finish(cancel);
    el.setPointerCapture?.(pointerId);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    active = { el, onMove, onUp, onCancel, cancel };
    return true;
  };
}
