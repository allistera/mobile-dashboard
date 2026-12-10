import { computed, defineComponent, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import {
  executeCommand,
  fetchState,
  fetchStatesMap,
  resolveImageUrl,
  wsCommands,
} from "../services/homeAssistant.js";
import { useEscape } from "../composables/useEscape.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { onStateChange } from "../services/haLive.js";
import { stepIndex, swipeDirection } from "../services/gestures.js";
import { formatRelativeTime } from "../services/automationText.js";
import { cameraActions, securityAlarm } from "../data/securitySpec.js";
import Icon from "../components/Icon.jsx";

const modes = Object.keys(securityAlarm.modes);

/* Design placeholder rows, shown only until real HA history arrives. */
const fallbackActivity = [
  { id: "a", node: "accent", title: "Front door locked", sub: "2 min ago · auto-lock" },
  { id: "b", node: "warn", title: "Motion detected · Driveway", sub: "18 min ago · clip saved" },
  { id: "c", node: "warn", title: "Garage door opened", sub: "1 hr ago · manual" },
  { id: "d", node: "accent", title: "Away mode armed", sub: "3 hr ago · by Allister" },
];

// newline, carriage return and form feed all end a CSS string: hex-escape them
const CSS_STRING_ESCAPES = { "\n": "\\a ", "\r": "\\d ", "\f": "\\c " };
/* Quoted, escaped CSS url() so image URLs with spaces, quotes or parentheses
   can't break out of the background-image declaration. */
const cssUrl = (url) =>
  `url("${String(url).replace(/["\\\n\r\f]/g, (ch) => CSS_STRING_ESCAPES[ch] ?? `\\${ch}`)}")`;

// How long after a user toggle the action poll leaves that entity alone, so a
// poll can't revert an in-flight write (matches the store's post-edit guard).
const ACTION_EDIT_GUARD_MS = 6000;
const isUnknownState = (state) => state === "unavailable" || state === "unknown";
// Only these states have an obvious opposite to toggle to. Anything else
// (jammed, locking, unlocking, open, unavailable...) is shown as-is and the
// button is disabled rather than guessing which command the user meant.
const ACTIONABLE_STATES = { lock: ["locked", "unlocked"], light: ["on", "off"] };
const isActionable = (domain, state) => ACTIONABLE_STATES[domain]?.includes(state) ?? false;
const stateLabel = (state) =>
  isUnknownState(state) ? "Unknown" : state.charAt(0).toUpperCase() + state.slice(1);

export default defineComponent({
  name: "SecurityView",
  setup() {
    const store = useDashboardStore();
    const router = useRouter();

    // Keep the armed hero + segmented control in sync with Alarmo, the zone
    // cards in sync with their sensors, and the camera stills fresh — all fed
    // by one shared /api/states dump per poll. On a security screen a silent
    // background refresh runs every 30s.
    const offline = ref(false);
    const syncedAt = ref(null);
    usePollWhileVisible(
      async () => {
        const map = await fetchStatesMap().catch(() => null);
        offline.value = !map;
        if (map) syncedAt.value = new Date();
        store.fetchAlarm(map);
        store.refreshZones(map);
        store.fetchCameras(map);
        store.fetchActivity();
      },
      30000,
      { liveMs: LIVE_RECONCILE_MS },
    ); // pushes cover alarm, zones, cameras, timeline
    // While live, pushes are the freshness signal for the status line (polls
    // are minutes apart then). Throttled: HA can push several events a second.
    onMounted(() => {
      const unsubscribe = onStateChange(() => {
        if (syncedAt.value && Date.now() - syncedAt.value.getTime() < 5000) return;
        offline.value = false;
        syncedAt.value = new Date();
      });
      onUnmounted(unsubscribe);
    });

    const statusLine = computed(() => {
      if (offline.value) return "offline — showing last known state";
      if (!syncedAt.value) return "connecting…";
      return `live · updated ${formatRelativeTime(syncedAt.value)}`;
    });
    const liveCameraCount = computed(() => store.cameras.filter((camera) => camera.live).length);

    // Fullscreen live-feed viewer, opened from a wired camera tile's expand
    // icon. Preferred feed is proper HLS video (camera/stream over the WS
    // API), played natively on Safari/iOS or through hls.js elsewhere. When
    // the camera has no stream source (or HA can't start one) it falls back
    // to the MJPEG proxy, whose URL needs a fresh access token from the
    // camera's state; until either arrives show the tile's last still.
    const viewer = ref(null); // { name, src, video } | null
    const videoEl = ref(null);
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
      hlsPlayer = new Hls();
      hlsPlayer.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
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
    let actionsTimer = null;
    const actionEditedAt = {}; // entity -> ms of the last user toggle

    // Skip entities with a write in flight or edited within the guard window,
    // so a poll can't flip the button back mid-command.
    const isActionGuarded = (entity) =>
      actionPending.value[entity] ||
      Date.now() - (actionEditedAt[entity] ?? 0) < ACTION_EDIT_GUARD_MS;

    const loadActionStates = async () => {
      if (!activeActions.value.length) return;
      const actions = activeActions.value;
      const promises = actions.map(async (action) => {
        if (isActionGuarded(action.entity)) return;
        try {
          const state = await fetchState(action.entity);
          // viewer switched camera or a write started while fetching
          if (activeActions.value !== actions || isActionGuarded(action.entity)) return;
          actionStates.value[action.entity] = {
            state: state.state,
            name: state.attributes?.friendly_name ?? action.name,
          };
        } catch {
          // Never invent a lock/light state. A transient failure keeps the
          // last known value (same as the screen's "last known state" mode);
          // with nothing known yet, record it as unknown so the button is
          // disabled rather than offering a guessed action.
          if (activeActions.value !== actions) return;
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
      activeActions.value = cameraActions[cam.id] || [];
      actionStates.value = {};
      actionPending.value = {};
      actionError.value = "";

      loadActionStates();
      if (actionsTimer) clearInterval(actionsTimer);
      actionsTimer = setInterval(() => {
        if (document.visibilityState === "visible") loadActionStates();
      }, 4000);

      viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: false };
      try {
        const [stream] = await wsCommands([{ type: "camera/stream", entity_id: cam.entity }]);
        if (token !== openSeq) return; // superseded by a newer open/close
        if (stream?.url) {
          viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: true };
          playHls(cam, resolveImageUrl(stream.url), token);
          return;
        }
      } catch {
        // no stream source / WS unreachable — fall through to MJPEG
      }
      openMjpeg(cam, token);
    };

    /* --- swipe between cameras in the fullscreen viewer ----------------- */
    const wiredCameras = computed(() => store.cameras.filter((cam) => cam.entity));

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
    onMounted(() => {
      window.addEventListener("keydown", onViewerKey);
      onUnmounted(() => window.removeEventListener("keydown", onViewerKey));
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
        setTimeout(loadActionStates, ACTION_EDIT_GUARD_MS + 100);
      }
    };

    // Clearing src before unmount makes the browser drop the MJPEG connection
    // — removing the node alone can leave the multipart stream open.
    const streamImg = ref(null);
    const closeViewer = () => {
      if (streamImg.value) streamImg.value.src = "";
      openSeq++; // abandon any open still awaiting the network
      stopHls();
      autoplayBlocked.value = false;
      viewer.value = null;
      activeActions.value = [];
      actionPending.value = {};
      actionError.value = "";
      if (actionsTimer) {
        clearInterval(actionsTimer);
        actionsTimer = null;
      }
    };
    onUnmounted(closeViewer);
    useEscape(closeViewer);

    // Hero eyebrow follows the raw alarm state, not just the selected segment.
    const eyebrow = computed(() => {
      if (store.securityState === securityAlarm.triggeredState) return "ALARM TRIGGERED";
      if (store.securityState === "arming" || store.securityState === "pending")
        return "SYSTEM ARMING";
      return store.securityMode === "Off" ? "SYSTEM DISARMED" : "SYSTEM ARMED";
    });

    return () => (
      <section class="screen" id="screen-security" style="gap:18px">
        <div class="row-between" style="align-items:flex-start;padding-top:4px">
          <div>
            <div class="h1">Security</div>
            <div
              class="subtle"
              style={`margin-top:2px${offline.value ? ";color:var(--warn-fg)" : ""}`}
            >
              {statusLine.value}
            </div>
          </div>
          <button
            type="button"
            class="iconbtn"
            aria-label="History"
            onClick={() => router.push("/events")}
          >
            <Icon name="history" />
          </button>
        </div>

        {/* armed hero */}
        <div class="armed-hero">
          <div class="row-between">
            <div style="display:flex;align-items:center;gap:12px">
              <div class="ic">
                <Icon name="shield" fill />
              </div>
              <div>
                <div class="eyebrow2">{eyebrow.value}</div>
                <div class="mode">{store.securityMode} mode</div>
              </div>
            </div>
            <div class="pulse"></div>
          </div>
          <div class="desc">
            Protecting {store.zones.length} zones · {liveCameraCount.value} cameras live
          </div>
          <div class="armseg">
            {modes.map((mode) => (
              <button
                key={mode}
                type="button"
                class={["opt", { active: store.securityMode === mode }]}
                disabled={Boolean(store.pendingCommand)}
                onClick={() => store.setSecurityMode(mode)}
              >
                {store.pendingCommand === mode ? "Confirming…" : mode}
              </button>
            ))}
          </div>
        </div>

        {/* cameras */}
        <div>
          <div class="row-between" style="margin-bottom:11px">
            <span class="section-head">Cameras</span>
          </div>
          <div class="cams">
            {store.cameras.map((cam) => (
              <div
                class="cam"
                key={cam.id}
                style={
                  cam.img
                    ? `background-image:${cssUrl(cam.img)};background-size:cover;background-position:center`
                    : cam.bg
                }
              >
                <div class="scrim"></div>
                {/* wired cameras earn the badge by streaming/recording;
                    placeholder tiles keep it as part of the design */}
                {(cam.live || !cam.entity) && (
                  <div class="live">
                    <span class="ld"></span>
                    <span class="lt">LIVE</span>
                  </div>
                )}
                <div class="caption">
                  <div class="c1">{cam.name}</div>
                  <div class="c2">now</div>
                </div>
                {cam.entity && (
                  <button
                    type="button"
                    class="expand"
                    aria-label={`Open ${cam.name} live feed`}
                    onClick={() => openCamera(cam)}
                  >
                    <Icon name="fullscreen" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* zones */}
        <div>
          <div class="row-between" style="margin-bottom:11px">
            <span class="section-head">Zones</span>
            <span class="section-link">{store.zones.length} sensors</span>
          </div>
          <div class="zones">
            {store.zones.map((zone) => (
              <div class={["zone", { sep: zone.separator }]} key={zone.id}>
                <div class={["ic", zone.open ? "alert" : "neutral"]}>
                  <Icon name={zone.icon} fill={zone.fill} />
                </div>
                <div class="nm">{zone.name}</div>
                <div class={["pill-status", zone.open ? "warn" : "ok"]}>
                  <span class="pd"></span>
                  {zone.status}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* recent activity */}
        <div>
          <div class="row-between" style="margin-bottom:13px">
            <span class="section-head">Recent activity</span>
          </div>
          <div class="timeline">
            {(store.activity.length
              ? store.activity.map((item) => ({
                  id: item.id,
                  node: item.warn ? "warn" : "accent",
                  title: item.title,
                  sub: formatRelativeTime(item.when),
                }))
              : fallbackActivity
            ).map((item, index, items) => (
              <div class="tl-item" key={item.id}>
                <div class="tl-rail">
                  <div class={["node", item.node]}></div>
                  {index < items.length - 1 && <div class="line"></div>}
                </div>
                <div class="tl-body">
                  <div class="t">{item.title}</div>
                  <div class="s">{item.sub}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* fullscreen live-feed viewer (tap backdrop, ✕, or Esc to close;
            swipe / arrow keys step through the wired cameras) */}
        {viewer.value && (
          <div
            class="camviewer"
            onClick={onBackdropClick}
            onPointerdown={onViewerPointerDown}
            onPointerup={onViewerPointerUp}
            onPointercancel={() => (swipeFrom = null)}
          >
            <div class="cv-head">
              <div>
                <div class="cv-title">{viewer.value.name}</div>
                <div class="cv-sub">
                  <span class="ld"></span> live feed
                </div>
              </div>
              <button type="button" class="cv-close" aria-label="Close" onClick={closeViewer}>
                <Icon name="close" />
              </button>
            </div>
            {viewer.value.video ? (
              <video
                ref={videoEl}
                class="cv-feed"
                autoplay
                muted
                playsinline
                controls={autoplayBlocked.value}
                poster={viewer.value.src || undefined}
                onClick={(event) => event.stopPropagation()}
              />
            ) : (
              <img
                ref={streamImg}
                class="cv-feed"
                src={viewer.value.src}
                alt={`${viewer.value.name} live feed`}
                draggable={false}
                onClick={(event) => event.stopPropagation()}
                onError={(event) => {
                  // stale still token / dropped stream — blank instead of a broken glyph
                  if (event.target.getAttribute("src")) event.target.removeAttribute("src");
                }}
              />
            )}

            {/* camera position dots — tap one to jump straight to it */}
            {wiredCameras.value.length > 1 && (
              <div class="cv-dots" onClick={(event) => event.stopPropagation()}>
                {wiredCameras.value.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    class={["cv-dot", { active: cam.id === viewer.value.id }]}
                    aria-label={`View ${cam.name}`}
                    onClick={() => cam.id !== viewer.value.id && openCamera(cam)}
                  />
                ))}
              </div>
            )}

            {/* Direct action overlays */}
            {activeActions.value.length > 0 && (
              <div class="cv-actions" onClick={(event) => event.stopPropagation()}>
                {actionError.value && (
                  <div class="cv-action-error" role="alert">
                    {actionError.value}
                  </div>
                )}
                {activeActions.value.map((action) => {
                  const stateObj = actionStates.value[action.entity];
                  const isLoading = !stateObj || actionPending.value[action.entity];
                  const isUnknown =
                    Boolean(stateObj) && !isActionable(action.domain, stateObj.state);
                  const isLocked = stateObj && stateObj.state === "locked";
                  const isOn = stateObj && stateObj.state === "on";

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
                    label = isLoading
                      ? "Loading..."
                      : isUnknown
                        ? stateLabel(stateObj.state)
                        : isOn
                          ? "On"
                          : "Off";
                    iconName = isOn ? "lightbulb" : "lightbulb_outline";
                    btnClass = isOn ? "active-light" : "";
                  }

                  return (
                    <button
                      key={action.entity}
                      type="button"
                      class={["cv-action-btn", btnClass]}
                      disabled={isLoading || isUnknown}
                      onClick={() => toggleAction(action)}
                    >
                      <Icon name={iconName} fill={isLocked || isOn} />
                      <span>
                        {action.name}: {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    );
  },
});
