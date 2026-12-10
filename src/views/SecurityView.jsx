import { computed, defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { useCameraViewer } from "../composables/useCameraViewer.js";
import { onStateChange } from "../services/haLive.js";
import { formatRelativeTime } from "../services/automationText.js";
import { cssUrl } from "../services/cssUrl.js";
import { securityAlarm } from "../data/securitySpec.js";
import CameraViewer from "../components/CameraViewer.jsx";
import Icon from "../components/Icon.jsx";

const modes = Object.keys(securityAlarm.modes);

/* Design placeholder rows, shown only until real HA history arrives. */
const fallbackActivity = [
  { id: "a", node: "accent", title: "Front door locked", sub: "2 min ago · auto-lock" },
  { id: "b", node: "warn", title: "Motion detected · Driveway", sub: "18 min ago · clip saved" },
  { id: "c", node: "warn", title: "Garage door opened", sub: "1 hr ago · manual" },
  { id: "d", node: "accent", title: "Away mode armed", sub: "3 hr ago · by Allister" },
];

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

    // Fullscreen live-feed viewer + its camera action buttons (see
    // useCameraViewer); opened from a wired camera tile's expand icon.
    const cameraViewer = useCameraViewer({ cameras: computed(() => store.cameras) });
    const { openCamera } = cameraViewer;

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

        <CameraViewer camera={cameraViewer} />
      </section>
    );
  },
});
