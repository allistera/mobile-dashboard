import { defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import {
  clearCommandAudit,
  COMMAND_AUDIT_EVENT,
  fetchLogbook,
  getCommandAudit,
} from "../services/homeAssistant.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height
const POLL_MS = 30000; // refresh cadence (the full-house logbook is a big payload)
const WINDOW_MS = 3600 * 1000; // how far back the feed reaches (a busy hour is ~400 events)
const MAX_ROWS = 60;

/* States that get the amber (warn) timeline node — something is happening;
   everything else gets the calm accent node, like the security timeline. */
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
    const hasAuditEntries = ref(false);
    const error = ref("");
    const loaded = ref(false);
    let homeAssistantEvents = [];

    const refreshCombinedEvents = () => {
      const audit = getCommandAudit();
      hasAuditEntries.value = audit.length > 0;
      const commandEvents = audit.map((entry) => ({
        id: `command-${entry.id}`,
        when: new Date(entry.completedAt ?? entry.requestedAt),
        name: entry.label,
        label:
          entry.status === "succeeded"
            ? "Confirmed"
            : entry.status === "failed"
              ? "Failed"
              : entry.status === "cancelled"
                ? "Cancelled"
                : "Requested",
        sub: `${entry.command}${entry.entityId ? ` · ${entry.entityId}` : ""}`,
        active: entry.status === "failed",
      }));
      events.value = [...commandEvents, ...homeAssistantEvents]
        .filter((entry) => !Number.isNaN(entry.when.getTime()))
        .sort((a, b) => b.when - a.when)
        .slice(0, MAX_ROWS);
    };

    // Poll the HA logbook for every individual event in the window — state
    // changes, automation triggers, script runs — exactly what the logbook
    // panel in Home Assistant shows. Paused while the page is hidden.
    const refresh = async () => {
      try {
        const start = new Date(Date.now() - WINDOW_MS).toISOString();
        const entries = await fetchLogbook(start);
        const seenIds = new Map(); // base id → times seen, for collision suffixes
        homeAssistantEvents = entries
          .filter((entry) => entry.name && (entry.state != null || entry.message))
          .map((entry) => {
            const when = new Date(entry.when);
            const domain = entry.domain ?? entry.entity_id?.split(".")[0] ?? "";
            const state = entry.state != null ? String(entry.state) : "";
            // stable across polls so rows aren't re-created as the window
            // slides; a suffix only when one entity logs twice in one instant
            const baseId = `${entry.entity_id ?? entry.name}-${entry.when}`;
            const count = seenIds.get(baseId) ?? 0;
            seenIds.set(baseId, count + 1);
            return {
              id: count ? `${baseId}-${count}` : baseId,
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
              active: state ? ACTIVE_STATES.has(state) : true,
            };
          })
          .reverse();
        refreshCombinedEvents();
        error.value = "";
      } catch (err) {
        error.value = err.message;
      } finally {
        loaded.value = true;
      }
    };
    usePollWhileVisible(refresh, POLL_MS);

    const onAudit = () => refreshCombinedEvents();
    onMounted(() => {
      refreshCombinedEvents();
      window.addEventListener(COMMAND_AUDIT_EVENT, onAudit);
    });
    onUnmounted(() => {
      window.removeEventListener(COMMAND_AUDIT_EVENT, onAudit);
    });

    // Group the feed by day, each group a security-style timeline: coloured
    // node on a rail (amber = active state, accent = calm), title + sub line.
    const renderGroups = () => {
      const groups = [];
      for (const item of events.value) {
        const day = item.when.toDateString();
        if (!groups.length || groups[groups.length - 1].day !== day) {
          groups.push({ day, label: dayLabel(item.when), items: [] });
        }
        groups[groups.length - 1].items.push(item);
      }
      return groups.map((group) => (
        <div key={group.day}>
          <div class="row-between" style="margin-bottom:13px">
            <span class="section-head">{group.label}</span>
          </div>
          <div class="timeline" style="margin-bottom:16px">
            {group.items.map((item, index) => (
              <div class="tl-item" key={item.id}>
                <div class="tl-rail">
                  <div class={["node", item.active ? "warn" : "accent"]}></div>
                  {index < group.items.length - 1 && <div class="line"></div>}
                </div>
                <div class="tl-body">
                  <div class="t">
                    {item.name} → {item.label}
                  </div>
                  <div class="s">
                    {item.when.toLocaleTimeString("en-GB", { hour12: false })} · {item.sub}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ));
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

        <div class="row-between">
          <p class="subtle">Home Assistant activity plus confirmed dashboard commands.</p>
          {hasAuditEntries.value && (
            <button
              type="button"
              class="btn-quiet"
              onClick={() => {
                clearCommandAudit();
                refreshCombinedEvents();
              }}
            >
              Clear commands
            </button>
          )}
        </div>

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}

        {!error.value && loaded.value && !events.value.length && (
          <p class="subtle">Nothing logged in the last few hours.</p>
        )}

        {renderGroups()}
      </section>
    );
  },
});
