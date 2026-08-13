import { ref, watch, nextTick, onMounted, onBeforeUnmount } from "vue";

/* Marquee-scroll a label only when it overflows its container. Attach
   `container` to the clipping box and `content` to the inner (moving) span,
   and pass the reactive text so the measurement re-runs when it changes.
   `overflowing` is true only when the text is wider than the box, so callers
   can keep a static (ellipsis) label until scrolling is actually needed.

   The scroll distance + a duration scaled for a roughly constant speed are
   published as CSS custom properties on the container; the animation itself
   lives in CSS (and is disabled under prefers-reduced-motion). */
export function useMarquee(text) {
  const container = ref(null);
  const content = ref(null);
  const overflowing = ref(false);

  const measure = () => {
    const box = container.value;
    const inner = content.value;
    if (!box || !inner) return;

    const distance = inner.scrollWidth - box.clientWidth;
    overflowing.value = distance > 1;
    if (overflowing.value) {
      box.style.setProperty("--marquee-distance", `${distance}px`);
      // ~40px/s for the moving portion, plus a couple seconds of end-pauses
      box.style.setProperty("--marquee-duration", `${(distance / 40 + 3).toFixed(1)}s`);
    }
  };

  let observer;
  onMounted(() => {
    measure();
    // Re-measure once web fonts settle (their metrics change text width).
    document.fonts?.ready?.then(measure);
    // ...and whenever the container is resized (rotation, layout changes).
    const Observer = globalThis.ResizeObserver;
    if (Observer instanceof Function && container.value) {
      observer = new Observer(measure);
      observer.observe(container.value);
    }
  });

  onBeforeUnmount(() => observer?.disconnect());

  // Re-measure after the DOM updates with a new label.
  watch(
    () => text?.value,
    () => nextTick(measure),
  );

  return { container, content, overflowing };
}
