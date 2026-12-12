import { onMounted, onBeforeUnmount } from "vue";
import { isLive } from "../services/haLive.js";

/* Reconciliation cadence for push-backed views while the socket is live. */
export const LIVE_RECONCILE_MS = 5 * 60 * 1000;

/* Call `refresh` on start and every `ms` after — but only while the page is
   visible. A backgrounded tab / locked phone stops hitting Home Assistant
   entirely; returning to the foreground refreshes immediately instead of
   waiting out the rest of the interval.

   `liveMs` (optional): for views whose state also arrives as live WebSocket
   pushes. While the socket is up, the interval only refreshes once `liveMs`
   has passed since the last run — a reconciliation pass for missed events —
   and drops back to every `ms` as soon as the socket goes down.

   Framework-free so it can be unit-tested; usePollWhileVisible ties it to a
   component's lifecycle. `live` is injectable for tests. */
export function createVisiblePoller(refresh, ms, { liveMs, live = isLive } = {}) {
  let timer = null;
  let lastRun = 0;
  const run = () => {
    lastRun = Date.now();
    refresh();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") run();
  };
  return {
    start() {
      if (document.visibilityState === "visible") run();
      timer = setInterval(() => {
        if (document.visibilityState !== "visible") return;
        if (liveMs && live() && Date.now() - lastRun < liveMs) return;
        run();
      }, ms);
      document.addEventListener("visibilitychange", onVisibility);
    },
    stop() {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}

export function usePollWhileVisible(refresh, ms, options) {
  const poller = createVisiblePoller(refresh, ms, options);
  onMounted(() => poller.start());
  onBeforeUnmount(() => poller.stop());
}
