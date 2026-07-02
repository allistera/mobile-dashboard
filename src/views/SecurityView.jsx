import { computed, defineComponent, onMounted, onUnmounted } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";
import Icon from "../components/Icon.jsx";

const modes = ["Off", "Home", "Away", "Night"];

const cameras = [
  {
    id: "front",
    name: "Front Door",
    tag: "front door",
    bg: "background:repeating-linear-gradient(45deg,oklch(0.34 0.012 265) 0 14px,oklch(0.3 0.014 265) 14px 28px)",
  },
  {
    id: "back",
    name: "Back Yard",
    tag: "back yard",
    bg: "background:repeating-linear-gradient(45deg,oklch(0.36 0.014 150) 0 14px,oklch(0.32 0.016 150) 14px 28px)",
  },
  {
    id: "garage",
    name: "Garage",
    tag: "garage",
    bg: "background:repeating-linear-gradient(45deg,oklch(0.33 0.012 60) 0 14px,oklch(0.29 0.014 55) 14px 28px)",
  },
  {
    id: "drive",
    name: "Driveway",
    tag: "driveway",
    bg: "background:repeating-linear-gradient(45deg,oklch(0.34 0.012 290) 0 14px,oklch(0.3 0.014 290) 14px 28px)",
  },
];

const zones = [
  {
    id: "door",
    icon: "lock",
    fill: true,
    tone: "neutral",
    name: "Front Door",
    status: "Locked",
    statusTone: "ok",
  },
  {
    id: "garage",
    icon: "garage",
    fill: true,
    tone: "alert",
    name: "Garage Door",
    status: "Open",
    statusTone: "warn",
  },
  {
    id: "windows",
    icon: "window",
    fill: false,
    tone: "neutral",
    name: "Windows · 3",
    status: "Closed",
    statusTone: "ok",
  },
  {
    id: "motion",
    icon: "sensors",
    fill: false,
    tone: "neutral",
    name: "Motion sensors",
    status: "Clear",
    statusTone: "ok",
  },
];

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

    // Keep the armed hero + segmented control in sync with Alarmo.
    onMounted(() => {
      const refresh = () => store.fetchAlarm();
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
          <div class="desc">Protecting 6 zones · 4 cameras live</div>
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
            {cameras.map((cam) => (
              <div class="cam" key={cam.id} style={cam.bg}>
                <div class="scrim"></div>
                <span class="feedtag">{cam.tag}</span>
                <div class="live">
                  <span class="ld"></span>
                  <span class="lt">LIVE</span>
                </div>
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
            <span class="section-link">6 sensors</span>
          </div>
          <div class="zones">
            {zones.map((zone) => (
              <div class="zone" key={zone.id}>
                <div class={["ic", zone.tone]}>
                  <Icon name={zone.icon} fill={zone.fill} />
                </div>
                <div class="nm">{zone.name}</div>
                <div class={["pill-status", zone.statusTone]}>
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
