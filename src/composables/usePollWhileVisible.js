import { onMounted, onBeforeUnmount } from "vue";

/* Call `refresh` on mount and every `ms` after — but only while the page is
   visible. A backgrounded tab / locked phone stops hitting Home Assistant
   entirely; returning to the foreground refreshes immediately instead of
   waiting out the rest of the interval. */
export function usePollWhileVisible(refresh, ms) {
  let timer = null;
  const onVisibility = () => {
    if (document.visibilityState === "visible") refresh();
  };
  onMounted(() => {
    refresh();
    timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, ms);
    document.addEventListener("visibilitychange", onVisibility);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  });
}
