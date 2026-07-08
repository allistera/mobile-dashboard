import { computed, defineComponent, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";
import {
  callService,
  fetchState,
  fetchStatesMap,
  resolveImageUrl,
  wsCommands,
} from "../services/homeAssistant.js";
import { useEscape } from "../composables/useEscape.js";
import Icon from "../components/Icon.jsx";

const modes = ["Off", "Home", "Away", "Night"];

/* Design placeholder rows, shown only until real HA history arrives. */
const fallbackActivity = [
  { id: "a", node: "accent", title: "Front door locked", sub: "2 min ago · auto-lock" },
  { id: "b", node: "warn", title: "Motion detected · Driveway", sub: "18 min ago · clip saved" },
  { id: "c", node: "warn", title: "Garage door opened", sub: "1 hr ago · manual" },
  { id: "d", node: "accent", title: "Away mode armed", sub: "3 hr ago · by Allister" },
];

/* "2 min ago" / "1 hr ago" / "2 days ago" for a timeline timestamp. */
function relativeTime(when) {
  const mins = Math.round((Date.now() - when.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// Camera specific direct actions mapping
const CAMERA_ACTIONS = {
  cameras_front_door: [
    {
      entity: "lock.front_door",
      name: "Front Door",
      icon: "lock",
      domain: "lock",
    },
    {
      entity: "light.hallway_lights",
      name: "Porch Light",
      icon: "lightbulb",
      domain: "light",
    },
  ],
  cameras_front_road: [
    {
      entity: "lock.front_door",
      name: "Front Door",
      icon: "lock",
      domain: "lock",
    },
  ],
  cameras_front_garden: [
    {
      entity: "light.hallway_lights",
      name: "Driveway Light",
      icon: "lightbulb",
      domain: "light",
    },
  ],
  cameras_back_garden: [
    {
      entity: "light.living_room",
      name: "Garden Light",
      icon: "lightbulb",
      domain: "light",
    },
  ],
};

export default defineComponent({
  name: "SecurityView",
  setup() {
    const store = useDashboardStore();

    // Keep the armed hero + segmented control in sync with Alarmo, the zone
    // cards in sync with their sensors, and the camera stills fresh — all fed
    // by one shared /api/states dump per poll. On a security screen a silent
    // background refresh runs every 30s.
    const offline = ref(false);
    const syncedAt = ref(null);
    onMounted(() => {
      const refresh = async () => {
        const map = await fetchStatesMap().catch(() => null);
        offline.value = !map;
        if (map) syncedAt.value = new Date();
        store.fetchAlarm(map);
        store.refreshZones(map);
        store.fetchCameras(map);
        store.fetchActivity();
      };
      refresh();
      const timer = setInterval(refresh, 30000);
      onUnmounted(() => clearInterval(timer));
    });

    const statusLine = computed(() => {
      if (offline.value) return "offline — showing last known state";
      if (!syncedAt.value) return "connecting…";
      return `live · updated ${relativeTime(syncedAt.value)}`;
    });

    // Fullscreen live-feed viewer, opened from a wired camera tile's expand
    // icon. Preferred feed is proper HLS video (camera/stream over the WS
    // API), played natively on Safari/iOS or through hls.js elsewhere. When
    // the camera has no stream source (or HA can't start one) it falls back
    // to the MJPEG proxy, whose URL needs a fresh access token from the
    // camera's state; until either arrives show the tile's last still.
    const viewer = ref(null); // { name, src, video } | null
    const videoEl = ref(null);
    let hlsPlayer = null; // hls.js instance (non-Safari), torn down on close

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
    const playHls = async (cam, url) => {
      await nextTick(); // let the <video> mount
      const video = videoEl.value;
      if (!video || viewer.value?.id !== cam.id) return;
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
        video.play().catch(() => {
          // autoplay refused — the user can tap the native controls
        });
        return;
      }
      const { default: Hls } = await import("hls.js");
      if (!Hls.isSupported() || viewer.value?.id !== cam.id) {
        openMjpeg(cam);
        return;
      }
      hlsPlayer = new Hls();
      hlsPlayer.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          stopHls();
          openMjpeg(cam);
        }
      });
      hlsPlayer.loadSource(url);
      hlsPlayer.attachMedia(video);
      video.play().catch(() => {
        // autoplay refused — the user can tap the native controls
      });
    };

    /* MJPEG fallback: swap the still for the multipart proxy stream. */
    const openMjpeg = async (cam) => {
      if (viewer.value?.id !== cam.id) return;
      viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: false };
      try {
        const state = await fetchState(cam.entity);
        const token = state.attributes?.access_token;
        if (token && viewer.value?.id === cam.id && !viewer.value.video) {
          viewer.value = {
            id: cam.id,
            name: cam.name,
            src: resolveImageUrl(`/api/camera_proxy_stream/${cam.entity}?token=${token}`),
            video: false,
          };
        }
      } catch {
        // not connected / offline — keep showing the still
      }
    };
    const activeActions = ref([]);
    const actionStates = ref({});
    let actionsTimer = null;

    const loadActionStates = async () => {
      if (!activeActions.value.length) return;
      const promises = activeActions.value.map(async (action) => {
        try {
          const state = await fetchState(action.entity);
          actionStates.value[action.entity] = {
            state: state.state,
            name: state.attributes?.friendly_name ?? action.name,
          };
        } catch {
          // offline fallback
          if (actionStates.value[action.entity] === undefined) {
            actionStates.value[action.entity] = {
              state: action.domain === "lock" ? "locked" : "off",
              name: action.name,
            };
          }
        }
      });
      await Promise.all(promises);
    };

    const openCamera = async (cam) => {
      if (!cam.entity) return; // placeholder tile — no feed to open
      // switching cameras (swipe) — drop the previous feed first
      stopHls();
      if (streamImg.value) streamImg.value.src = "";
      activeActions.value = CAMERA_ACTIONS[cam.id] || [];
      actionStates.value = {};

      loadActionStates();
      if (actionsTimer) clearInterval(actionsTimer);
      actionsTimer = setInterval(loadActionStates, 4000);

      viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: false };
      try {
        const [stream] = await wsCommands([{ type: "camera/stream", entity_id: cam.entity }]);
        if (stream?.url && viewer.value?.id === cam.id) {
          viewer.value = { id: cam.id, name: cam.name, src: cam.img, video: true };
          playHls(cam, resolveImageUrl(stream.url));
          return;
        }
      } catch {
        // no stream source / WS unreachable — fall through to MJPEG
      }
      openMjpeg(cam);
    };

    /* --- swipe between cameras in the fullscreen viewer ----------------- */
    const wiredCameras = computed(() => store.cameras.filter((cam) => cam.entity));

    /* Open the wired camera `direction` (+1/-1) away from the current one,
       wrapping at the ends. */
    const stepCamera = (direction) => {
      const cams = wiredCameras.value;
      if (!viewer.value || cams.length < 2) return;
      const index = cams.findIndex((cam) => cam.id === viewer.value.id);
      openCamera(cams[(index + direction + cams.length) % cams.length]);
    };

    // A horizontal drag over the viewer switches camera; anything shorter is
    // a tap. The click that follows a swipe must not close the viewer, so
    // note when the last swipe happened and let the backdrop ignore it.
    let swipeFrom = null; // pointerdown position, null while not tracking
    let swipedAt = 0;
    const SWIPE_MIN_PX = 60;
    const onViewerPointerDown = (event) => {
      swipeFrom = { x: event.clientX, y: event.clientY };
    };
    const onViewerPointerUp = (event) => {
      if (!swipeFrom) return;
      const dx = event.clientX - swipeFrom.x;
      const dy = event.clientY - swipeFrom.y;
      swipeFrom = null;
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      swipedAt = Date.now();
      stepCamera(dx < 0 ? 1 : -1); // swipe left → next camera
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

    const toggleAction = (action) => {
      const current = actionStates.value[action.entity];
      if (!current) return;

      if (action.domain === "lock") {
        const nextState = current.state === "locked" ? "unlocked" : "locked";
        current.state = nextState;
        callService("lock", nextState === "locked" ? "lock" : "unlock", {
          entity_id: action.entity,
        }).catch(() => {});
      } else if (action.domain === "light") {
        const nextState = current.state === "on" ? "off" : "on";
        current.state = nextState;
        callService("light", nextState === "on" ? "turn_on" : "turn_off", {
          entity_id: action.entity,
        }).catch(() => {});
      }

      setTimeout(loadActionStates, 1000);
    };

    // Clearing src before unmount makes the browser drop the MJPEG connection
    // — removing the node alone can leave the multipart stream open.
    const streamImg = ref(null);
    const closeViewer = () => {
      if (streamImg.value) streamImg.value.src = "";
      stopHls();
      viewer.value = null;
      activeActions.value = [];
      if (actionsTimer) {
        clearInterval(actionsTimer);
        actionsTimer = null;
      }
    };
    onUnmounted(closeViewer);
    useEscape(closeViewer);

    // Hero eyebrow follows the raw alarm state, not just the selected segment.
    const eyebrow = computed(() => {
      if (store.securityState === "triggered") return "ALARM TRIGGERED";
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
          <button type="button" class="iconbtn" aria-label="History">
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
          <div class="desc">Protecting {store.zones.length} zones · 4 cameras live</div>
          <div class="armseg">
            {modes.map((mode) => (
              <button
                key={mode}
                type="button"
                class={["opt", { active: store.securityMode === mode }]}
                onClick={() => store.setSecurityMode(mode)}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* cameras */}
        <div>
          <div class="row-between" style="margin-bottom:11px">
            <span class="section-head">Cameras</span>
            <span class="section-link accent">View all</span>
          </div>
          <div class="cams">
            {store.cameras.map((cam) => (
              <div
                class="cam"
                key={cam.id}
                style={
                  cam.img
                    ? `background-image:url(${cam.img});background-size:cover;background-position:center`
                    : cam.bg
                }
              >
                <div class="scrim"></div>
                <span class="feedtag">{cam.tag}</span>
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
                  sub: relativeTime(item.when),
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
                controls={false}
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
                {activeActions.value.map((action) => {
                  const stateObj = actionStates.value[action.entity];
                  const isLoading = !stateObj;
                  const isLocked = stateObj && stateObj.state === "locked";
                  const isOn = stateObj && stateObj.state === "on";

                  let label = action.name;
                  let iconName = action.icon;
                  let btnClass = "";

                  if (action.domain === "lock") {
                    label = isLoading ? "Loading..." : isLocked ? "Locked" : "Unlocked";
                    iconName = isLocked ? "lock" : "lock_open";
                    btnClass = isLocked ? "active-lock" : "";
                  } else if (action.domain === "light") {
                    label = isLoading ? "Loading..." : isOn ? "On" : "Off";
                    iconName = isOn ? "lightbulb" : "lightbulb_outline";
                    btnClass = isOn ? "active-light" : "";
                  }

                  return (
                    <button
                      key={action.entity}
                      type="button"
                      class={["cv-action-btn", btnClass]}
                      disabled={isLoading}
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
