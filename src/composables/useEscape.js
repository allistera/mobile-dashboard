import { onMounted, onBeforeUnmount } from "vue";

/* Run `handler` whenever Escape is pressed while the component is mounted.
   Used by the overlay screens (room detail, connected hubs) to close. */
export function useEscape(handler) {
  const onKeydown = (event) => {
    if (event.key === "Escape") handler();
  };
  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
