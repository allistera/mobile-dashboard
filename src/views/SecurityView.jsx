import { computed, defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";
import { fetchState, fetchStatesMap, resolveImageUrl } from "../services/homeAssistant.js";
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

export default defineComponent({
  name: "SecurityView",
  setup() {
    const store = useDashboardStore();

    // Keep the armed hero + segmented control in sync with Alarmo, the zone
    // cards in sync with their sensors, and the camera stills fresh — all fed
    // by one shared /api/states dump per poll. On a security screen a silent
    // failure is dangerous, so the header tracks staleness explicitly.
    const syncedAt = ref(null); // Date of the last successful refresh
    const offline = ref(false);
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
    // icon. The MJPEG stream URL (/api/camera_proxy_stream) needs a fresh
    // access token, so fetch the camera's state at open time; until it
    // arrives (or if HA is unreachable) show the tile's last still instead.
    const viewer = ref(null); // { name, src } | null
    const openCamera = async (cam) => {
      if (!cam.entity) return; // placeholder tile — no feed to open
      viewer.value = { name: cam.name, src: cam.img };
      try {
        const state = await fetchState(cam.entity);
        const token = state.attributes?.access_token;
        if (token && viewer.value?.name === cam.name) {
          viewer.value = {
            name: cam.name,
            src: resolveImageUrl(`/api/camera_proxy_stream/${cam.entity}?token=${token}`),
          };
        }
      } catch {
        // not connected / offline — keep showing the still
      }
    };
    // Clearing src before unmount makes the browser drop the MJPEG connection
    // — removing the node alone can leave the multipart stream open.
    const streamImg = ref(null);
    const closeViewer = () => {
      if (streamImg.value) streamImg.value.src = "";
      viewer.value = null;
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

        {/* fullscreen live-feed viewer (tap backdrop, ✕, or Esc to close) */}
        {viewer.value && (
          <div class="camviewer" onClick={closeViewer}>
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
            <img
              ref={streamImg}
              class="cv-feed"
              src={viewer.value.src}
              alt={`${viewer.value.name} live feed`}
              onClick={(event) => event.stopPropagation()}
              onError={(event) => {
                // stale still token / dropped stream — blank instead of a broken glyph
                if (event.target.getAttribute("src")) event.target.removeAttribute("src");
              }}
            />
          </div>
        )}
      </section>
    );
  },
});
