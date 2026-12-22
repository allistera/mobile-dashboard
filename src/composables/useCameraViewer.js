import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import {
  executeCommand,
  fetchState,
  resolveImageUrl,
  wsCommands,
} from "../services/homeAssistant.js";
import { onStateChange } from "../services/haLive.js";
import { stepIndex, swipeDirection } from "../services/gestures.js";
import { cameraActions } from "../data/securitySpec.js";
import { useEscape } from "./useEscape.js";
import { createVisiblePoller, LIVE_RECONCILE_MS } from "./usePollWhileVisible.js";

// How long after a user toggle the action poll leaves that entity alone, so a
// poll can't revert an in-flight write (matches the store's post-edit guard).
export const ACTION_EDIT_GUARD_MS = 6000;
const ACTION_POLL_MS = 30000; // only while the live connection is down
const isUnknownState = (state) => state === "unavailable" || state === "unknown";
// Only these states have an obvious opposite to toggle to. Anything else
// (jammed, locking, unlocking, open, unavailable...) is shown as-is and the
// button is disabled rather than guessing which command the user meant.
const ACTIONABLE_STATES = { lock: ["locked", "unlocked"], light: ["on", "off"] };
export const isActionable = (domain, state) => ACTIONABLE_STATES[domain]?.includes(state) ?? false;
export const stateLabel = (state) =>
  isUnknownState(state) ? "Unknown" : state.charAt(0).toUpperCase() + state.slice(1);

/* How one camera action button reads: label, icon, styling and whether it
   can be pressed, given the entity's last known state (undefined until the
   first read) and whether a write for it is in flight. */
export function actionButtonState(action, stateObj, pending) {
  const isLoading = !stateObj || Boolean(pending);
  const isUnknown = Boolean(stateObj) && !isActionable(action.domain, stateObj.state);
  const isLocked = Boolean(stateObj) && stateObj.state === "locked";
  const isOn = Boolean(stateObj) && stateObj.state === "on";

  let label = action.name;
  let iconName = action.icon;
  let btnClass = "";

  if (action.domain === "lock") {
    label = isLoading
      ? "Loading..."
      : isUnknown
        ? stateLabel(stateObj.state)
        : isLocked
          ? "Locked"
          : "Unlocked";
    iconName = isLocked ? "lock" : "lock_open";
    btnClass = isLocked ? "active-lock" : "";
  } else if (action.domain === "light") {
    label = isLoading ? "Loading..." : isUnknown ? stateLabel(stateObj.state) : isOn ? "On" : "Off";
    iconName = isOn ? "lightbulb" : "lightbulb_outline";
    btnClass = isOn ? "active-light" : "";
  }

  return { label, iconName, btnClass, disabled: isLoading || isUnknown, fill: isLocked || isOn };
}

/* Fullscreen live-feed viewer, opened from a wired camera tile's expand
   icon. Preferred feed is proper HLS video (camera/stream over the WS
   API), played natively on Safari/iOS or through hls.js elsewhere. When
   the camera has no stream source (or HA can't start one) it falls back
   to the MJPEG proxy, whose URL needs a fresh access token from the
   camera's state; until either arrives show the tile's last still.

   Also owns the per-camera action buttons (security.yaml camera_actions),
   swipe / arrow-key / dot navigation between wired cameras, and closing on
   Esc or unmount. `cameras` is the screen's camera list (a ref/computed);
   `actions` maps a camera id to its buttons.
   Rendered by components/CameraViewer.jsx. */
export function useCameraViewer({ cameras, actions = cameraActions }) {
  const viewer = ref(null); // { name, src, video } | null
  const videoEl = ref(null);
  // Clearing src before unmount makes the browser drop the MJPEG connection
  // — removing the node alone can leave the multipart stream open.
  const streamImg = ref(null);
  let hlsPlayer = null; // hls.js instance (non-Safari), torn down on close
  // Bumped on every open/close; async steps bail when it no longer matches,
  // so a fast A -> B -> A swipe can't start two players for camera A.
  let openSeq = 0;
  // Autoplay refused: expose the native controls so the user can tap play.
  const autoplayBlocked = ref(false);
  // Only a NotAllowedError means autoplay was refused; an AbortError from an
  // interrupted load (e.g. a new source) is not a reason to show controls.
  const onPlayRefused = (token, err) => {
    if (token === openSeq && err?.name === "NotAllowedError") autoplayBlocked.value = true;
  };

  const stopHls = () => {
    if (hlsPlayer) {
      hlsPlayer.destroy();
      hlsPlayer = null;
    }
    if (videoEl.value) videoEl.value.removeAttribute("src");
  };

  /* Point the <video> at an HLS playlist: natively where supported (iOS /
     macOS Safari), otherwise through hls.js (lazy-loaded — it only ships
     to browsers that open a stream). Fatal playback errors drop the viewer
     back to the MJPEG path. */
  const playHls = async (cam, url, token) => {
    await nextTick(); // let the <video> mount
    const video = videoEl.value;
    if (!video || token !== openSeq) return;
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      video.play().catch((err) => onPlayRefused(token, err));
      return;
    }
    const { default: Hls } = await import("hls.js");
    if (token !== openSeq) return;
    if (!Hls.isSupported()) {
      openMjpeg(cam, token);
      return;
    }
    stopHls(); // never orphan a previous player
    const player = new Hls();
    hlsPlayer = player;
    player.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal && token === openSeq && hlsPlayer === player) {
        stopHls();
        openMjpeg(cam, token);
      }
    });
    hlsPlayer.loadSource(url);
    hlsPlayer.attachMedia(video);
    video.play().catch((err) => onPlayRefused(token, err));
  };

  /* MJPEG fallback: swap the still for the multipart proxy stream. */
  const openMjpeg = async (cam, token) => {
    if (token !== openSeq) return;
    viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: false };
    try {
      const state = await fetchState(cam.entity);
      const accessToken = state.attributes?.access_token;
      if (accessToken && token === openSeq && !viewer.value?.video) {
        viewer.value = {
          id: cam.id,
          name: cam.name,
          src: resolveImageUrl(`/api/camera_proxy_stream/${cam.entity}?token=${accessToken}`),
          video: false,
        };
      }
    } catch {
      // not connected / offline — keep showing the still
    }
  };
  const activeActions = ref([]);
  const actionStates = ref({});
  const actionPending = ref({});
  const actionError = ref("");
  let actionsPoller = null;
  let actionRereadTimer = null;
  let actionEditedAt = {}; // entity -> ms of the last user toggle

  // Skip entities with a write in flight or edited within the guard window,
  // so a poll can't flip the button back mid-command.
  const isActionGuarded = (entity) =>
    actionPending.value[entity] ||
    Date.now() - (actionEditedAt[entity] ?? 0) < ACTION_EDIT_GUARD_MS;

  const showActionState = (action, state) => {
    actionStates.value[action.entity] = {
      state: state.state,
      name: state.attributes?.friendly_name ?? action.name,
    };
  };
  const applyActionChange = (entity, state) => {
    const action = activeActions.value.find((item) => item.entity === entity);
    if (action && !isActionGuarded(entity)) showActionState(action, state);
  };

  const loadActionStates = async () => {
    if (!activeActions.value.length) return;
    const shown = activeActions.value;
    const promises = shown.map(async (action) => {
      if (isActionGuarded(action.entity)) return;
      try {
        const state = await fetchState(action.entity);
        // viewer switched camera or a write started while fetching
        if (activeActions.value !== shown || isActionGuarded(action.entity)) return;
        showActionState(action, state);
      } catch {
        // Never invent a lock/light state. A transient failure keeps the
        // last known value (same as the screen's "last known state" mode);
        // with nothing known yet, record it as unknown so the button is
        // disabled rather than offering a guessed action.
        if (activeActions.value !== shown) return;
        if (actionStates.value[action.entity] === undefined) {
          actionStates.value[action.entity] = { state: "unavailable", name: action.name };
        }
      }
    });
    await Promise.all(promises);
  };

  const openCamera = async (cam) => {
    if (!cam.entity) return; // placeholder tile — no feed to open
    const token = ++openSeq;
    // switching cameras (swipe) — drop the previous feed first
    stopHls();
    autoplayBlocked.value = false;
    if (streamImg.value) streamImg.value.src = "";
    activeActions.value = actions[cam.id] ?? [];
    actionStates.value = {};
    actionPending.value = {};
    actionError.value = "";

    actionsPoller?.stop();
    actionsPoller = null;
    if (activeActions.value.length) {
      // changes arrive as pushes; the poll covers the time without them
      actionsPoller = createVisiblePoller(loadActionStates, ACTION_POLL_MS, {
        liveMs: LIVE_RECONCILE_MS,
      });
      actionsPoller.start();
    }

    viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: false };
    try {
      const [stream] = await wsCommands([{ type: "camera/stream", entity_id: cam.entity }]);
      if (token !== openSeq) return; // superseded by a newer open/close
      if (stream?.url) {
        viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: true };
        await playHls(cam, resolveImageUrl(stream.url), token);
        return;
      }
    } catch {
      // A failed lazy import or player setup also needs the MJPEG fallback.
      if (token !== openSeq) return;
      stopHls();
    }
    openMjpeg(cam, token);
  };

  /* --- swipe between cameras in the fullscreen viewer ----------------- */
  const wiredCameras = computed(() => cameras.value.filter((cam) => cam.entity));

  /* Open the wired camera `direction` (+1/-1) away from the current one,
     wrapping at the ends. */
  const stepCamera = (direction) => {
    const cams = wiredCameras.value;
    if (!viewer.value || cams.length < 2) return;
    const index = cams.findIndex((cam) => cam.id === viewer.value.id);
    openCamera(cams[stepIndex(index, direction, cams.length)]);
  };

  // A horizontal drag over the viewer switches camera; anything shorter is
  // a tap. The click that follows a swipe must not close the viewer, so
  // note when the last swipe happened and let the backdrop ignore it.
  let swipeFrom = null; // pointerdown position, null while not tracking
  let swipedAt = 0;
  const onViewerPointerDown = (event) => {
    swipeFrom = { x: event.clientX, y: event.clientY };
  };
  const onViewerPointerUp = (event) => {
    if (!swipeFrom) return;
    const direction = swipeDirection(event.clientX - swipeFrom.x, event.clientY - swipeFrom.y);
    swipeFrom = null;
    if (!direction) return;
    swipedAt = Date.now();
    stepCamera(direction); // swipe left → next camera
  };
  const onViewerPointerCancel = () => {
    swipeFrom = null;
  };
  const onBackdropClick = () => {
    if (Date.now() - swipedAt < 400) return; // that "click" was a swipe
    closeViewer();
  };

  // arrow keys mirror the swipe on desktop
  const onViewerKey = (event) => {
    if (!viewer.value) return;
    if (event.key === "ArrowRight") stepCamera(1);
    if (event.key === "ArrowLeft") stepCamera(-1);
  };
  let stopChanges = null;
  onMounted(() => {
    window.addEventListener("keydown", onViewerKey);
    stopChanges = onStateChange(applyActionChange);
  });
  onUnmounted(() => {
    window.removeEventListener("keydown", onViewerKey);
    stopChanges?.();
    stopChanges = null;
  });

  const toggleAction = async (action) => {
    const current = actionStates.value[action.entity];
    if (!current || !isActionable(action.domain, current.state)) return;
    const token = openSeq; // the viewer this command was started from
    const previousState = current.state;
    let domain;
    let service;

    if (action.domain === "lock") {
      const nextState = current.state === "locked" ? "unlocked" : "locked";
      current.state = nextState;
      domain = "lock";
      service = nextState === "locked" ? "lock" : "unlock";
    } else if (action.domain === "light") {
      const nextState = current.state === "on" ? "off" : "on";
      current.state = nextState;
      domain = "light";
      service = nextState === "on" ? "turn_on" : "turn_off";
    }
    if (!domain || !service) return;

    // Roll back through the live map entry, not the captured object, in case
    // it was replaced (e.g. the viewer reopened) while the command ran.
    const rollback = () => {
      const live = actionStates.value[action.entity];
      if (live) live.state = previousState;
    };
    actionEditedAt[action.entity] = Date.now();
    actionPending.value = { ...actionPending.value, [action.entity]: true };
    actionError.value = "";
    try {
      const result = await executeCommand({
        domain,
        service,
        data: { entity_id: action.entity },
        label: `${service === "unlock" ? "Unlock" : service === "lock" ? "Lock" : service === "turn_on" ? "Turn on" : "Turn off"} ${action.name}`,
      });
      if (result?.cancelled) rollback();
    } catch (err) {
      rollback();
      // don't show a failure from camera A on camera B's overlay
      if (token === openSeq) actionError.value = err?.message ?? `${action.name} command failed.`;
    } finally {
      actionPending.value = { ...actionPending.value, [action.entity]: false };
      // restart the guard from settle time: a confirm dialog or slow call can
      // outlast it, and HA may not report the new state for a moment
      actionEditedAt[action.entity] = Date.now();
      // re-read once the post-edit guard has lapsed
      clearTimeout(actionRereadTimer);
      actionRereadTimer = setTimeout(() => {
        actionRereadTimer = null;
        loadActionStates();
      }, ACTION_EDIT_GUARD_MS + 100);
    }
  };

  const closeViewer = () => {
    if (streamImg.value) streamImg.value.src = "";
    openSeq++; // abandon any open still awaiting the network
    stopHls();
    autoplayBlocked.value = false;
    viewer.value = null;
    activeActions.value = [];
    actionPending.value = {};
    actionError.value = "";
    actionEditedAt = {};
    clearTimeout(actionRereadTimer);
    actionRereadTimer = null;
    actionsPoller?.stop();
    actionsPoller = null;
  };
  onUnmounted(closeViewer);
  useEscape(closeViewer);

  return {
    viewer,
    videoEl,
    streamImg,
    autoplayBlocked,
    wiredCameras,
    activeActions,
    actionStates,
    actionPending,
    actionError,
    openCamera,
    closeViewer,
    stepCamera,
    toggleAction,
    onViewerPointerDown,
    onViewerPointerUp,
    onViewerPointerCancel,
    onBackdropClick,
  };
}
