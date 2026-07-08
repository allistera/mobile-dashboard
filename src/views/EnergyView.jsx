import { computed, defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { fetchHistory, fetchStatesMap } from "../services/homeAssistant.js";
import { onStateChange } from "../services/haLive.js";
import { energyDevices } from "../data/energySpec.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height
const POLL_MS = 30000;

/* "46 W" under a kilowatt, "1.24 kW" above. */
function formatWatts(watts) {
  if (watts == null) return "—";
  if (watts >= 1000) return `${(watts / 1000).toFixed(2)} kW`;
  return `${Math.round(watts)} W`;
}

/* Today's kWh from a total-increasing sensor's history: the sum of positive
   deltas since midnight, so a counter reset mid-day loses that one step
   instead of going negative. */
function todayFromHistory(points) {
  const values = points
    .map((point) => Number(point.state))
    .filter((value) => Number.isFinite(value));
  let total = 0;
  for (let i = 1; i < values.length; i += 1) {
    total += Math.max(0, values[i] - values[i - 1]);
  }
  return total;
}

export default defineComponent({
  name: "EnergyView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    // One row per energy_* element in energy.yaml, with the live fields the
    // polls/pushes fill in: watts (current draw) and todayKwh.
    const rows = ref(energyDevices.map((device) => ({ ...device, watts: null, todayKwh: null })));

    const refreshPower = async (map) => {
      const states = map ?? (await fetchStatesMap().catch(() => null));
      if (!states) return;
      for (const row of rows.value) {
        const value = Number(states[row.powerEntity]?.state);
        if (Number.isFinite(value)) row.watts = value;
      }
    };

    const refreshToday = async () => {
      const entities = rows.value.map((row) => row.energyEntity).filter(Boolean);
      if (!entities.length) return;
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      try {
        const history = await fetchHistory(entities, midnight.toISOString());
        for (const series of history) {
          const entityId = series[0]?.entity_id;
          const row = rows.value.find((r) => r.energyEntity === entityId);
          if (row) row.todayKwh = todayFromHistory(series);
        }
      } catch {
        // not connected / offline — keep current values
      }
    };

    onMounted(() => {
      const refresh = async () => {
        const map = await fetchStatesMap().catch(() => null);
        refreshPower(map);
        refreshToday();
      };
      refresh();
      const timer = setInterval(refresh, POLL_MS);
      // live push keeps the wattage current between polls
      const unsubscribe = onStateChange((entityId, state) => {
        const row = rows.value.find((r) => r.powerEntity === entityId);
        if (!row) return;
        const value = Number(state.state);
        if (Number.isFinite(value)) row.watts = value;
      });
      onUnmounted(() => {
        clearInterval(timer);
        unsubscribe();
      });
    });

    const totalWatts = computed(() => {
      const known = rows.value.filter((row) => row.watts != null);
      if (!known.length) return null;
      return known.reduce((sum, row) => sum + row.watts, 0);
    });
    const totalTodayKwh = computed(() => {
      const known = rows.value.filter((row) => row.todayKwh != null);
      if (!known.length) return null;
      return known.reduce((sum, row) => sum + row.todayKwh, 0);
    });

    return () => (
      <section class="subpage" id="screen-energy">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Energy
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        {/* live total across every monitored device */}
        <div class="energy-hero">
          <div class="big">{formatWatts(totalWatts.value)}</div>
          <div class="cap">
            right now · {rows.value.length} device{rows.value.length === 1 ? "" : "s"}
            {totalTodayKwh.value != null && ` · ${totalTodayKwh.value.toFixed(1)} kWh today`}
          </div>
        </div>

        <div class="energy-rows">
          {rows.value.map((row) => (
            <div class="energy-row" key={row.id}>
              <div class="ic">
                <Icon name={row.icon} fill />
              </div>
              <div class="nm">{row.name}</div>
              <div class="vals">
                <div class="w">{formatWatts(row.watts)}</div>
                {row.energyEntity && (
                  <div class="kwh">
                    {row.todayKwh == null ? "today —" : `${row.todayKwh.toFixed(2)} kWh today`}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  },
});
