import { computed, defineComponent, onMounted, onUnmounted } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";
import Icon from "../components/Icon.jsx";

const modes = ["Off", "Home", "Away", "Night"];

const activity = [
  { id: "a", node: "accent", line: true, title: "Front door locked", sub: "2 min ago · auto-lock" },
  {
    id: "b",
    node: "warn",
    line: true,
    title: "Motion detected · Driveway",
    sub: "18 min ago · clip saved",
  },
  { id: "c", node: "warn", line: true, title: "Garage door opened", sub: "1 hr ago · manual" },
  { id: "d", node: "accent", line: false, title: "Away mode armed", sub: "3 hr ago · by Allister" },
];

export default defineComponent({
  name: "SecurityView",
  setup() {
    const store = useDashboardStore();

    // Keep the armed hero + segmented control in sync with Alarmo, the zone
    // cards in sync with their sensors, and the camera stills fresh.
    onMounted(() => {
      const refresh = () => {
        store.fetchAlarm();
        store.refreshZones();
        store.fetchCameras();
      };
      refresh();
      const timer = setInterval(refresh, 30000);
      onUnmounted(() => clearInterval(timer));
    });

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
            <div class="subtle" style="margin-top:2px">
              Tuesday · all systems online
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
                <div class="expand">
                  <Icon name="fullscreen" />
                </div>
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
            {activity.map((item) => (
              <div class="tl-item" key={item.id}>
                <div class="tl-rail">
                  <div class={["node", item.node]}></div>
                  {item.line && <div class="line"></div>}
                </div>
                <div class="tl-body">
                  <div class="t">{item.title}</div>
                  <div class="s">{item.sub}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  },
});
