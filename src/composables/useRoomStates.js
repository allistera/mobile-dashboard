import { onMounted, onBeforeUnmount } from "vue";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { onLiveConnect, onStateChange } from "../services/haLive.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "./usePollWhileVisible.js";

// Room views own local state outside the dashboard store. Catch up on reconnect
// and deliver only events that can affect the mounted view.
export function useRoomStates(entities, applySnapshot, applyChange) {
  const watched = new Set(entities.filter(Boolean));
  let pending;
  const refresh = async () => {
    const request = fetchStatesMap();
    if (pending === request) return;
    pending = request;
    const map = await request.catch(() => null);
    if (pending !== request) return;
    pending = null;
    applySnapshot(map);
  };
  usePollWhileVisible(refresh, 30000, { liveMs: LIVE_RECONCILE_MS });

  let stopChanges;
  let stopConnect;
  onMounted(() => {
    stopChanges = onStateChange((id, state) => {
      if (watched.has(id)) applyChange(id, state);
    });
    stopConnect = onLiveConnect(refresh);
  });
  onBeforeUnmount(() => {
    pending = null;
    stopChanges?.();
    stopConnect?.();
  });
}
