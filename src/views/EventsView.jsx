import { defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { fetchLogbook } from "../services/homeAssistant.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height
const POLL_MS = 10000; // refresh cadence for the live feed
const WINDOW_MS = 3600 * 1000; // how far back the feed reaches (a busy hour is ~400 events)
const MAX_ROWS = 60;

/* Icon per entity domain (Material Symbols); anything unlisted gets a bolt. */
const DOMAIN_ICONS = {
  light: "lightbulb",
  switch: "toggle_on",
  binary_sensor: "sensors",
  sensor: "speed",
  media_player: "cast",
  automation: "smart_toy",
  script: "play_arrow",
  scene: "palette",
  camera: "videocam",
  climate: "device_thermostat",
  alarm_control_panel: "shield",
  person: "person",
  lock: "lock",
  cover: "blinds",
  fan: "mode_fan",
  vacuum: "vacuum",
};

/* States that light the icon up amber (something is happening), matching the
   logbook's active/inactive treatment. */
const ACTIVE_STATES = new Set([
  "on",
  "open",
  "opening",
  "unlocked",
  "playing",
  "home",
  "heat",
  "cool",
  "triggered",
  "detected",
  "armed_home",
  "armed_away",
  "armed_night",
  "arming",
  "pending",
]);

/* "armed_home" → "Armed home", "on" → "On" — readable state labels. */
function humanState(state) {
  const text = String(state).replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* Binary sensors read like the HA logbook: motion/presence sensors say
   Detected/Clear, contact sensors say Open/Closed (the REST logbook doesn't
   carry device_class, so infer it from the entity id). */
function binaryLabel(entityId, state) {
  if (/motion|occupancy|presence/i.test(entityId)) return state === "on" ? "Detected" : "Clear";
  if (/door|window|contact/i.test(entityId)) return state === "on" ? "Open" : "Closed";
  return humanState(state);
}

/* "Today · 3 July 2026" / "Yesterday · …" / "Tuesday · 1 July 2026" */
function dayLabel(when) {
  const date = when.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86400000);
  if (when.toDateString() === today.toDateString()) return `Today · ${date}`;
  if (when.toDateString() === yesterday.toDateString()) return `Yesterday · ${date}`;
  return `${when.toLocaleDateString("en-GB", { weekday: "long" })} · ${date}`;
}

export default defineComponent({
  name: "EventsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const events = ref([]); // newest first: { id, when, name, label, sub, icon, active }
    const error = ref("");
    const loaded = ref(false);

    // Poll the HA logbook for every individual event in the window — state
    // changes, automation triggers, script runs — exactly what the logbook
    // panel in Home Assistant shows.
    onMounted(() => {
      const refresh = async () => {
        try {
          const start = new Date(Date.now() - WINDOW_MS).toISOString();
          const entries = await fetchLogbook(start);
          events.value = entries
            .filter((entry) => entry.name && (entry.state != null || entry.message))
            .map((entry) => {
              const when = new Date(entry.when);
              const domain = entry.domain ?? entry.entity_id?.split(".")[0] ?? "";
              const state = entry.state != null ? String(entry.state) : "";
              return {
                id: `${entry.entity_id ?? entry.name}-${entry.when}`,
                when,
                name: entry.name,
                // state changes read "→ On"; automation/script entries carry a
                // message ("has been triggered") shown as "→ Triggered"
                label: state
                  ? domain === "binary_sensor"
                    ? binaryLabel(entry.entity_id ?? "", state)
                    : humanState(state)
                  : /triggered/i.test(entry.message ?? "")
                    ? "Triggered"
                    : humanState(entry.message ?? ""),
                sub: entry.entity_id ?? domain,
                icon: /motion|occupancy|presence/i.test(entry.entity_id ?? "")
                  ? "directions_walk"
                  : (DOMAIN_ICONS[domain] ?? "bolt"),
                active: state ? ACTIVE_STATES.has(state) : true,
              };
            })
            .reverse()
            .slice(0, MAX_ROWS);
          error.value = "";
        } catch (err) {
          error.value = err.message;
        } finally {
          loaded.value = true;
        }
      };
      refresh();
      const timer = setInterval(refresh, POLL_MS);
      onUnmounted(() => clearInterval(timer));
    });

    const renderRows = () => {
      const rows = [];
      let lastDay = "";
      for (const item of events.value) {
        const day = item.when.toDateString();
        if (day !== lastDay) {
          lastDay = day;
          rows.push(
            <div class="evt-day" key={`day-${day}`}>
              {dayLabel(item.when)}
            </div>,
          );
        }
        rows.push(
          <div class="evt" key={item.id}>
            <div class="tm">{item.when.toLocaleTimeString("en-GB", { hour12: false })}</div>
            <div class={["ic", item.active ? "active" : "neutral"]}>
              <Icon name={item.icon} fill={item.active} />
            </div>
            <div class="evt-body">
              <div class="t">
                {item.name} <span class="arrow">→</span> {item.label}
              </div>
              {item.sub && <div class="s">{item.sub}</div>}
            </div>
          </div>,
        );
      }
      return rows;
    };

    return () => (
      <section class="subpage" id="screen-events">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Events
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        <p class="subtle">Live activity from Home Assistant — every event as it happens.</p>

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}

        {!error.value && loaded.value && !events.value.length && (
          <p class="subtle">Nothing logged in the last few hours.</p>
        )}

        <div class="evts" style="margin-bottom:14px">
          {renderRows()}
        </div>
      </section>
    );
  },
});
