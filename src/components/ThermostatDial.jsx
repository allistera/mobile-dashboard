import { computed, defineComponent, onBeforeUnmount } from "vue";
import { usePointerDrag } from "../composables/usePointerDrag.js";
import { isClimateTargetWired, useDashboardStore } from "../stores/dashboard.js";

/* Arc geometry: a 270° sweep starting at 225° (from the top, clockwise), on
   a radius-40 circle in the 100×100 viewBox; ARC_LENGTH is that arc's length. */
const ARC_START_DEG = 225;
const ARC_SWEEP_DEG = 270;
const ARC_LENGTH = 188.5;
const ARC_PATH = "M 21.72 78.28 A 40 40 0 1 1 78.28 78.28";
const KEY_COMMIT_DELAY_MS = 600; // pause after the last key press before writing

/* Radial heating-target dial shared by the Home climate hero and the Room
   detail climate card. Reads/writes the store's climate target: dragging
   previews locally and commits once on release (like the brightness bars);
   keys preview and commit once typing pauses. Display-only until Home Assistant
   has reported the target. */
export default defineComponent({
  name: "ThermostatDial",
  props: {
    large: { type: Boolean, default: false },
    statusLabel: { type: String, default: "" },
    label: { type: String, default: "Heating target temperature" },
  },
  setup(props) {
    const store = useDashboardStore();
    const isReady = () => isClimateTargetWired() && store.setTemp !== null;

    const bounds = () => ({ min: store.setTempMin || 15, max: store.setTempMax || 25 });

    const pct = computed(() => {
      const { min, max } = bounds();
      return Math.min(1, Math.max(0, (store.setTemp - min) / (max - min)));
    });

    const handle = computed(() => {
      // ARC_START_DEG is measured clockwise from 12 o'clock; SVG cos/sin start at 3 o'clock.
      const angleRad = (ARC_START_DEG - 90 + pct.value * ARC_SWEEP_DEG) * (Math.PI / 180);
      return { cx: 50 + 40 * Math.cos(angleRad), cy: 50 + 40 * Math.sin(angleRad) };
    });

    const startDrag = usePointerDrag();

    const onPointerdown = (event) => {
      if (!isReady()) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const { min, max } = bounds();
      let temp;

      const apply = (clientX, clientY) => {
        const x = clientX - (rect.left + rect.width / 2);
        const y = clientY - (rect.top + rect.height / 2);
        const angle = (Math.atan2(y, x) * (180 / Math.PI) + 90 + 360) % 360;
        const fromStart = (angle - ARC_START_DEG + 360) % 360;
        // in the dead zone at the bottom — snap to the nearest end
        const ratio =
          fromStart <= ARC_SWEEP_DEG
            ? fromStart / ARC_SWEEP_DEG
            : fromStart < ARC_SWEEP_DEG + (360 - ARC_SWEEP_DEG) / 2
              ? 1
              : 0;
        temp = min + ratio * (max - min);
        store.previewClimateTemp(temp);
      };

      // release commits once; an interrupted gesture or unmount reverts
      const started = startDrag(event, {
        move: (e) => apply(e.clientX, e.clientY),
        end: () => store.setClimateTemp(temp),
        cancel: () => store.cancelClimatePreview(),
      });
      if (started) apply(event.clientX, event.clientY);
    };

    // Keys preview immediately and commit once the user pauses, so holding an
    // arrow key sends one command instead of one per key repeat.
    let keyCommitTimer = null;
    const commitKeys = () => {
      if (keyCommitTimer === null) return;
      clearTimeout(keyCommitTimer);
      keyCommitTimer = null;
      store.setClimateTemp(store.setTemp);
    };

    const onKeydown = (event) => {
      if (!isReady()) return;
      const step = store.setTempStep || 0.5;
      const { min, max } = bounds();
      const targets = {
        ArrowUp: store.setTemp + step,
        ArrowRight: store.setTemp + step,
        ArrowDown: store.setTemp - step,
        ArrowLeft: store.setTemp - step,
        PageUp: store.setTemp + step * 4,
        PageDown: store.setTemp - step * 4,
        Home: min,
        End: max,
      };
      if (!(event.key in targets)) return;
      event.preventDefault();
      store.previewClimateTemp(targets[event.key]);
      clearTimeout(keyCommitTimer);
      keyCommitTimer = setTimeout(commitKeys, KEY_COMMIT_DELAY_MS);
    };

    onBeforeUnmount(commitKeys); // keys already chose a value: keep it

    return () => {
      const gradientId = props.large ? "thermostat-gradient-large" : "thermostat-gradient";
      const strokeWidth = props.large ? "5.5" : "6.5";
      const { min, max } = bounds();
      const ready = isReady();
      return (
        <div
          class={["thermo-dial", { large: props.large }]}
          role="slider"
          tabindex={ready ? 0 : undefined}
          aria-disabled={ready ? undefined : "true"}
          aria-label={props.label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={store.setTemp ?? undefined}
          aria-valuetext={ready ? `${store.setTemp} °C` : "Unknown"}
          onPointerdown={onPointerdown}
          onKeydown={onKeydown}
          onBlur={commitKeys}
        >
          <svg viewBox="0 0 100 100">
            <defs>
              <linearGradient id={gradientId} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="oklch(0.7 0.09 230)" />
                <stop offset="60%" stop-color="oklch(0.82 0.1 90)" />
                <stop offset="100%" stop-color="oklch(0.65 0.15 40)" />
              </linearGradient>
            </defs>
            <path
              class="dial-track-bg"
              d={ARC_PATH}
              fill="none"
              stroke-width={strokeWidth}
              stroke-linecap="round"
            />
            <path
              class="dial-track-active"
              d={ARC_PATH}
              fill="none"
              stroke-width={strokeWidth}
              stroke-linecap="round"
              style={{
                strokeDashoffset: ARC_LENGTH * (1 - pct.value),
                // the default gradient comes from styles.css; the large dial
                // uses its own id so both can be mounted during a transition
                stroke: props.large ? `url(#${gradientId})` : undefined,
              }}
            />
            <circle
              class="dial-handle"
              cx={handle.value.cx}
              cy={handle.value.cy}
              r={props.large ? "4.5" : "5"}
            />
          </svg>
          <div class="dial-face">
            <span class="target-val">{store.setTemp === null ? "—" : <>{store.setTemp}°</>}</span>
            <span class="status-lbl">{props.statusLabel}</span>
          </div>
        </div>
      );
    };
  },
});
