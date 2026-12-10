import { computed, defineComponent, onBeforeUnmount } from "vue";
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
   keys preview and commit once typing pauses. Display-only while unwired. */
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

    // The active drag, so a second finger or an unmount can't leave
    // listeners (or an uncommitted preview) behind.
    let drag = null;
    const detach = () => {
      if (!drag) return;
      const { el, onMove, onUp, onCancel } = drag;
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      drag = null;
    };

    const onPointerdown = (event) => {
      // primary button / first finger only, and one drag at a time
      if (!isClimateTargetWired() || event.button !== 0 || drag) return;
      const el = event.currentTarget;
      const { pointerId } = event;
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

      const onMove = (e) => {
        if (e.pointerId === pointerId) apply(e.clientX, e.clientY);
      };
      // release commits once; an interrupted gesture (pointercancel) reverts
      const onUp = (e) => {
        if (e.pointerId !== pointerId) return;
        detach();
        store.setClimateTemp(temp);
      };
      const onCancel = (e) => {
        if (e.pointerId !== pointerId) return;
        detach();
        store.cancelClimatePreview();
      };

      el.setPointerCapture?.(pointerId);
      apply(event.clientX, event.clientY);
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onCancel);
      drag = { el, onMove, onUp, onCancel };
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
      if (!isClimateTargetWired()) return;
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

    onBeforeUnmount(() => {
      commitKeys(); // keys already chosen a value: keep it
      if (drag) {
        detach();
        store.cancelClimatePreview(); // a drag cut short never committed
      }
    });

    return () => {
      const gradientId = props.large ? "thermostat-gradient-large" : "thermostat-gradient";
      const strokeWidth = props.large ? "5.5" : "6.5";
      const { min, max } = bounds();
      const wired = isClimateTargetWired();
      return (
        <div
          class={["thermo-dial", { large: props.large }]}
          role="slider"
          tabindex={wired ? 0 : undefined}
          aria-disabled={wired ? undefined : "true"}
          aria-label={props.label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={store.setTemp}
          aria-valuetext={`${store.setTemp} °C`}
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
            <span class="target-val">{store.setTemp}°</span>
            <span class="status-lbl">{props.statusLabel}</span>
          </div>
        </div>
      );
    };
  },
});
