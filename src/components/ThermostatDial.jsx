import { computed, defineComponent } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";

/* Arc geometry: a 270° sweep starting at 225° (from the top, clockwise), on
   a radius-40 circle in the 100×100 viewBox; ARC_LENGTH is that arc's length. */
const ARC_START_DEG = 225;
const ARC_SWEEP_DEG = 270;
const ARC_LENGTH = 188.5;
const ARC_PATH = "M 21.72 78.28 A 40 40 0 1 1 78.28 78.28";

/* Radial heating-target dial shared by the Home climate hero and the Room
   detail climate card. Reads/writes the store's climate target: dragging
   previews locally and commits once on release (like the brightness bars);
   arrow keys step by one helper step. */
export default defineComponent({
  name: "ThermostatDial",
  props: {
    large: { type: Boolean, default: false },
    statusLabel: { type: String, default: "" },
    label: { type: String, default: "Heating target temperature" },
  },
  setup(props) {
    const store = useDashboardStore();

    const bounds = () => ({ min: store.setTempMin || 15, max: store.setTempMax || 25 });

    const pct = computed(() => {
      const { min, max } = bounds();
      return Math.min(1, Math.max(0, (store.setTemp - min) / (max - min)));
    });

    const handle = computed(() => {
      const angleRad = (ARC_START_DEG + pct.value * ARC_SWEEP_DEG) * (Math.PI / 180);
      return { cx: 50 + 40 * Math.cos(angleRad), cy: 50 + 40 * Math.sin(angleRad) };
    });

    const onPointerdown = (event) => {
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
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

      el.setPointerCapture?.(event.pointerId);
      apply(event.clientX, event.clientY);

      const move = (e) => apply(e.clientX, e.clientY);
      const end = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
        store.setClimateTemp(temp);
      };

      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    };

    const onKeydown = (event) => {
      const direction =
        event.key === "ArrowUp" || event.key === "ArrowRight"
          ? 1
          : event.key === "ArrowDown" || event.key === "ArrowLeft"
            ? -1
            : 0;
      if (!direction) return;
      event.preventDefault();
      store.nudgeTemp(direction);
    };

    return () => {
      const gradientId = props.large ? "thermostat-gradient-large" : "thermostat-gradient";
      const strokeWidth = props.large ? "5.5" : "6.5";
      const { min, max } = bounds();
      return (
        <div
          class={["thermo-dial", { large: props.large }]}
          role="slider"
          tabindex={0}
          aria-label={props.label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={store.setTemp}
          aria-valuetext={`${store.setTemp}°`}
          onPointerdown={onPointerdown}
          onKeydown={onKeydown}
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
            <span class="target-val">{store.setTemp}°</span>
            <span class="status-lbl">{props.statusLabel}</span>
          </div>
        </div>
      );
    };
  },
});
