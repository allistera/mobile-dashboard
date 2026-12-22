import { computed, defineComponent } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { unraidDisks, unraidHealth, unraidServer, unraidServices } from "../data/unraidSpec.js";
import Icon from "../components/Icon.jsx";
import StatTile from "../components/StatTile.jsx";

const NBSP = "\u00a0"; // reserves the eyebrow line height
const DISK_WARN_PERCENT = 90;

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/* "11 days" / "5 hours" / "3 minutes" since an ISO timestamp. */
function formatUptime(iso) {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return "";
  const [count, unit] =
    minutes >= 1440
      ? [Math.floor(minutes / 1440), "day"]
      : minutes >= 60
        ? [Math.floor(minutes / 60), "hour"]
        : [minutes, "minute"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export default defineComponent({
  name: "UnraidView",
  setup() {
    const store = useDashboardStore();

    usePollWhileVisible(
      async () => store.refreshUnraid(await fetchStatesMap().catch(() => null)),
      30000,
      { liveMs: LIVE_RECONCILE_MS },
    ); // pushes keep these current while live
    usePollWhileVisible(() => store.refreshStatsHistory("unraidStats"), 300000);

    // null = no usable reading (never fetched, unavailable or unknown)
    const reading = (entity) => {
      const state = store.unraidStates[entity]?.state;
      return state == null || state === "unavailable" || state === "unknown" ? null : state;
    };

    const status = computed(() => {
      if (!store.unraidStates[unraidServer.status]) return "Not connected";
      return capitalize(reading(unraidServer.status) ?? "offline");
    });
    const online = computed(() => reading(unraidServer.status) === "online");
    const summary = computed(() => {
      if (!online.value) return "No live data from the server";
      const version = reading(unraidServer.version);
      const uptime = formatUptime(reading(unraidServer.upSince));
      return [version && `Unraid ${version}`, uptime && `Up ${uptime}`].filter(Boolean).join(" · ");
    });
    const runningCount = computed(
      () => unraidServices.filter(({ entity }) => reading(entity) === "on").length,
    );

    const renderHealth = (item) => {
      const state = reading(item.entity);
      const ok = item.ok.includes(state);
      return (
        <div class="zone" key={item.id}>
          <div class={["ic", state === null || ok ? "neutral" : "alert"]}>
            <Icon name={item.icon} fill />
          </div>
          <div class="nm">{item.name}</div>
          {state === null ? (
            <span class="subtle">—</span>
          ) : (
            <div class={["pill-status", ok ? "ok" : "warn"]}>
              <span class="pd"></span>
              {[capitalize(state), item.suffix].filter(Boolean).join(" ")}
            </div>
          )}
        </div>
      );
    };

    const renderDisk = (disk) => {
      const state = reading(disk.entity);
      const percent = state === null ? null : Math.round(Number(state));
      const attributes = store.unraidStates[disk.entity]?.attributes ?? {};
      const failing = percent !== null && attributes.status && attributes.status !== "DISK_OK";
      const details =
        percent === null
          ? "No reading"
          : [
              attributes.used && attributes.total && `${attributes.used} of ${attributes.total}`,
              attributes.temperature_celsius != null && `${attributes.temperature_celsius}°C`,
              failing && "Disk problem",
            ]
              .filter(Boolean)
              .join(" · ");
      return (
        <div class="disk" key={disk.id}>
          <div class="row-between">
            <span class="nm">{disk.name}</span>
            <span class="pct">{percent === null ? "—" : `${percent}%`}</span>
          </div>
          <div
            class="disk-bar"
            role="meter"
            aria-label={`${disk.name} storage used`}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={percent ?? 0}
            aria-valuetext={percent === null ? "No reading" : `${percent}%`}
          >
            <div
              class={{ warn: failing || percent >= DISK_WARN_PERCENT }}
              style={{ width: `${percent ?? 0}%` }}
            ></div>
          </div>
          <span class="subtle">{details}</span>
        </div>
      );
    };

    const renderService = (service) => {
      const state = reading(service.entity);
      const label = state === null ? "—" : state === "on" ? "Running" : "Stopped";
      return (
        <div class="service" key={service.id}>
          <span class={["statusdot", state === "on" ? "on" : "off"]}></span>
          <div>
            <div class="nm">{service.name}</div>
            <div class="subtle">{label}</div>
          </div>
        </div>
      );
    };

    return () => (
      <section class="screen" id="screen-unraid">
        <div style="padding-top:4px">
          <div class="eyebrow" aria-hidden="true">
            {NBSP}
          </div>
          <div class="h1" style="margin-top:1px">
            Unraid
          </div>
        </div>

        <div class="armed-hero">
          <div class="row-between">
            <div style="display:flex;align-items:center;gap:12px">
              <div class="ic">
                <Icon name="dns" fill />
              </div>
              <div>
                <div class="eyebrow2">TOWER</div>
                <div class="mode">{status.value}</div>
              </div>
            </div>
            {online.value && <div class="pulse"></div>}
          </div>
          <div class="desc">{summary.value}</div>
        </div>

        <span class="section-head">Health</span>
        <div class="zones">{unraidHealth.map(renderHealth)}</div>

        <span class="section-head">Performance</span>
        <div class="tiles">
          {store.unraidStats.map((stat) => (
            // the store keeps a stat's last value; don't pass it off as current
            <StatTile key={stat.id} stat={online.value ? stat : { ...stat, value: null }} />
          ))}
        </div>

        <span class="section-head">Storage</span>
        <div class="zones">{unraidDisks.map(renderDisk)}</div>

        <div class="row-between">
          <span class="section-head">Services</span>
          {online.value && (
            <span class="section-link">
              {runningCount.value} of {unraidServices.length} running
            </span>
          )}
        </div>
        <div class="zones services">{unraidServices.map(renderService)}</div>
      </section>
    );
  },
});
