import { ref, onMounted, onBeforeUnmount } from "vue";

/* Make an `overflow-x` element scroll by click-and-drag with a mouse.
   Touch devices already swipe such a row natively (and keep their momentum),
   so we leave pointerType "touch" alone and only drive scroll for the mouse.
   A drag past a few pixels suppresses the click that would otherwise fire on
   whatever chip you release over, so dragging never triggers a chip. */
export function useDragScroll() {
  const el = ref(null);
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startScroll = 0;
  let resetMovedTimer = null;

  const onPointerDown = (event) => {
    if (!el.value || event.pointerType === "touch" || event.button !== 0) return;
    dragging = true;
    moved = false;
    startX = event.clientX;
    startScroll = el.value.scrollLeft;
  };

  const onPointerMove = (event) => {
    if (!dragging || !el.value) return;
    const dx = event.clientX - startX;
    if (Math.abs(dx) > 4) moved = true;
    el.value.scrollLeft = startScroll - dx;
  };

  const endDrag = () => {
    dragging = false;
    // The suppressing click fires synchronously after pointerup; if the drag
    // ended off the row no click comes at all, so clear the flag on the next
    // tick rather than leaving it armed to swallow the user's next real tap.
    clearTimeout(resetMovedTimer);
    resetMovedTimer = setTimeout(() => {
      resetMovedTimer = null;
      moved = false;
    }, 0);
  };

  // Capture phase so we can cancel the click before it reaches a chip.
  const onClickCapture = (event) => {
    if (!moved) return;
    event.stopPropagation();
    event.preventDefault();
    moved = false;
  };

  onMounted(() => {
    const node = el.value;
    if (!node) return;
    node.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    node.addEventListener("click", onClickCapture, true);
  });

  onBeforeUnmount(() => {
    clearTimeout(resetMovedTimer);
    resetMovedTimer = null;
    const node = el.value;
    if (node) {
      node.removeEventListener("pointerdown", onPointerDown);
      node.removeEventListener("click", onClickCapture, true);
    }
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", endDrag);
    window.removeEventListener("pointercancel", endDrag);
  });

  return el;
}
