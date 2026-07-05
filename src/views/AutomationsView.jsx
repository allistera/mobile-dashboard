import { defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { callService, fetchStatesMap, wsCommands } from "../services/homeAssistant.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height
const POLL_MS = 30000; // automations change rarely; refresh keeps last-run fresh
const GUARD_MS = 6000; // ignore polled state briefly after a local toggle
const toggledAt = {}; // entity_id → timestamp of the last local toggle

/* "3 min ago" / "2 hr ago" / "5 days ago" for the last-triggered sub-line. */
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
  name: "AutomationsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const automations = ref([]); // { id, name, on, lastTriggered } A→Z
    const categoryOf = ref({}); // entity_id → category name (from the registry)
    let categoriesLoaded = false; // retried after every poll until it succeeds
    const error = ref("");
    const loaded = ref(false);

    // Categories live in HA's registries (WebSocket API only): resolve each
    // automation's category id via the entity registry, then map it to its
    // display name via the category registry. Fetched once — categories
    // rarely change; a failed fetch just leaves one ungrouped list.
    const loadCategories = async (ids) => {
      try {
        const [cats, ...entries] = await wsCommands([
          { type: "config/category_registry/list", scope: "automation" },
          ...ids.map((id) => ({ type: "config/entity_registry/get", entity_id: id })),
        ]);
        const names = Object.fromEntries(cats.map((cat) => [cat.category_id, cat.name]));
        const map = {};
        for (const entry of entries) {
          const categoryId = entry?.categories?.automation;
          if (categoryId && names[categoryId]) map[entry.entity_id] = names[categoryId];
        }
        categoryOf.value = map;
        categoriesLoaded = true;
      } catch {
        // no registry access (older HA / blocked WS) — retried next poll
      }
    };

    // Pull every automation.* entity from HA: friendly name, enabled state,
    // and when it last ran. Skips entities toggled in the last few seconds so
    // a poll can't visibly revert an in-flight enable/disable.
    onMounted(() => {
      const refresh = async () => {
        try {
          const states = await fetchStatesMap();
          const list = Object.values(states)
            .filter((state) => state.entity_id.startsWith("automation."))
            .map((state) => {
              const last = state.attributes?.last_triggered;
              return {
                id: state.entity_id,
                name: state.attributes?.friendly_name ?? state.entity_id,
                on: state.state === "on",
                lastTriggered: last ? new Date(last) : null,
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name));
          const now = Date.now();
          automations.value = list.map((item) => {
            const guarded = now - (toggledAt[item.id] ?? 0) < GUARD_MS;
            const current = automations.value.find((a) => a.id === item.id);
            return guarded && current ? { ...item, on: current.on } : item;
          });
          error.value = "";
        } catch (err) {
          error.value = err.message;
        } finally {
          loaded.value = true;
        }
      };
      const tick = () =>
        refresh().then(() => {
          if (!categoriesLoaded && automations.value.length) {
            loadCategories(automations.value.map((item) => item.id));
          }
        });
      tick();
      const timer = setInterval(tick, POLL_MS);
      onUnmounted(() => clearInterval(timer));
    });

    // Bucket the automations by category name (A→Z); anything without a
    // category lands in "Other" — or one unlabelled group when no categories
    // exist at all.
    const grouped = () => {
      const buckets = new Map();
      for (const item of automations.value) {
        const category = categoryOf.value[item.id] ?? "Other";
        if (!buckets.has(category)) buckets.set(category, []);
        buckets.get(category).push(item);
      }
      if (buckets.size === 1 && buckets.has("Other")) {
        return [{ label: "Automations", items: buckets.get("Other") }];
      }
      return [...buckets.entries()]
        .sort(([a], [b]) => (a === "Other") - (b === "Other") || a.localeCompare(b))
        .map(([label, items]) => ({ label, items }));
    };

    /* Flip an automation on/off optimistically, then tell HA. */
    const toggle = (item) => {
      item.on = !item.on;
      toggledAt[item.id] = Date.now();
      callService("automation", item.on ? "turn_on" : "turn_off", {
        entity_id: item.id,
      }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    };

    return () => (
      <section class="subpage" id="screen-automations">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Automations
            </div>
          </div>
          <div style="display:flex;gap:9px">
            <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
              <Icon name="arrow_back" />
            </button>
            <button
              type="button"
              class="iconbtn accent"
              aria-label="Create automation"
              onClick={() => router.push("/automations/new")}
            >
              <Icon name="add" />
            </button>
          </div>
        </div>

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}

        {!error.value && loaded.value && !automations.value.length && (
          <p class="subtle">No automations found.</p>
        )}

        {grouped().map((group) => (
          <div class="group" key={group.label} style="margin-bottom:2px">
            <div class="ghead">
              <span class="gt">{group.label}</span>
              <span class="gc">
                {group.items.filter((a) => a.on).length} of {group.items.length} enabled
              </span>
            </div>
            {group.items.map((item) => (
              <div class="devrow" key={item.id}>
                <div
                  class="body"
                  role="button"
                  tabindex={0}
                  style="cursor:pointer"
                  aria-label={`Open ${item.name}`}
                  onClick={() => router.push(`/automations/${item.id.split(".")[1]}`)}
                  onKeydown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      router.push(`/automations/${item.id.split(".")[1]}`);
                    }
                  }}
                >
                  <div class="line">
                    <span class={["nm", { dim: !item.on }]}>{item.name}</span>
                  </div>
                  <div class="auto-sub">
                    {item.lastTriggered
                      ? `Last run ${relativeTime(item.lastTriggered)}`
                      : "Never triggered"}
                  </div>
                </div>
                <button
                  type="button"
                  class={["switch", { on: item.on }]}
                  role="switch"
                  aria-checked={item.on ? "true" : "false"}
                  aria-label={`${item.name} enabled`}
                  onClick={() => toggle(item)}
                >
                  <span class="knob"></span>
                </button>
              </div>
            ))}
          </div>
        ))}
      </section>
    );
  },
});
