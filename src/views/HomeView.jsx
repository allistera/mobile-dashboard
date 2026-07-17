import { computed, defineComponent } from "vue";
import { storeToRefs } from "pinia";
import { useDashboardStore } from "../stores/dashboard.js";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { useDragScroll } from "../composables/useDragScroll.js";
import { useMarquee } from "../composables/useMarquee.js";
import { homeChips } from "../data/homeSpec.js";
import Icon from "../components/Icon.jsx";
import Avatar from "../components/Avatar.jsx";

// Climate hero label + icon per hvac_action (or hvac_mode fallback).
const hvacLabels = {
  heating: { text: "HEATING", icon: "mode_heat" },
  heat: { text: "HEATING", icon: "mode_heat" },
  cooling: { text: "COOLING", icon: "ac_unit" },
  cool: { text: "COOLING", icon: "ac_unit" },
  idle: { text: "IDLE", icon: "thermostat" },
  off: { text: "OFF", icon: "power_settings_new" },
};

export default defineComponent({
  name: "HomeView",
  setup() {
    const store = useDashboardStore();
    const {
      scene,
      runningScenes,
      setTemp,
      currentTemp,
      climateAction,
      climateArea,
      mediaTitle,
      mediaSource,
      mediaArt,
      mediaState,
      display,
      tiles,
      stats,
    } = storeToRefs(store);
    const chiprow = useDragScroll();
    const {
      container: titleBox,
      content: titleInner,
      overflowing: titleScrolling,
    } = useMarquee(mediaTitle);

    const hvac = computed(
      () =>
        hvacLabels[climateAction.value] ?? {
          text: String(climateAction.value).toUpperCase(),
          icon: "thermostat",
        },
    );

    const dialPct = computed(() => {
      const min = store.setTempMin || 15;
      const max = store.setTempMax || 25;
      return Math.min(1, Math.max(0, (setTemp.value - min) / (max - min)));
    });

    const dialHandleCoords = computed(() => {
      const angleRad = (225 + dialPct.value * 270) * (Math.PI / 180);
      const cx = 50 + 40 * Math.cos(angleRad);
      const cy = 50 + 40 * Math.sin(angleRad);
      return { cx, cy };
    });

    const onThermostatPointer = (event) => {
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
      const min = store.setTempMin || 15;
      const max = store.setTempMax || 25;

      const apply = (clientX, clientY) => {
        const x = clientX - (rect.left + rect.width / 2);
        const y = clientY - (rect.top + rect.height / 2);

        let angle = Math.atan2(y, x) * (180 / Math.PI);
        angle = (angle + 90 + 360) % 360;

        let angleFromStart = (angle - 225 + 360) % 360;
        let percentage = 0;
        if (angleFromStart <= 270) {
          percentage = angleFromStart / 270;
        } else {
          percentage = angleFromStart < 315 ? 1 : 0;
        }

        const temp = min + percentage * (max - min);
        store.setClimateTemp(temp);
      };

      el.setPointerCapture?.(event.pointerId);
      apply(event.clientX, event.clientY);

      const move = (e) => apply(e.clientX, e.clientY);
      const end = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
      };

      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    };

    // Pull the live home values from Home Assistant, then refresh them
    // periodically so the hero + running-now rows track real device state.
    // One shared /api/states dump feeds every element; if it fails the
    // actions fall back to their own per-entity fetches (and fail silently).
    usePollWhileVisible(async () => {
      const map = await fetchStatesMap().catch(() => null);
      store.fetchCurrentTemp(map);
      store.fetchSetTemp(map);
      store.fetchClimateStatus(map);
      store.fetchMedia(map);
      store.refreshTiles(map);
      store.refreshStats(map);
      store.fetchSceneStates(map);
    }, 30000);

    // The quick-stat sparklines read /api/history, which is heavier than the
    // shared states dump, so they refresh on their own slower cadence.
    usePollWhileVisible(() => store.refreshStatsHistory(), 300000);

    // Drag/click the brightness bar to set the light's level. Pointer capture
    // keeps tracking the drag even if it leaves the bar; HA is written on
    // release (previewBrightness is visual-only during the drag).
    const onBrightnessPointer = (tile) => (event) => {
      const el = event.currentTarget;
      let pct = 0;
      const apply = (clientX) => {
        const rect = el.getBoundingClientRect();
        const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
        pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
        store.previewBrightness(tile.id, pct);
      };
      el.setPointerCapture?.(event.pointerId);
      apply(event.clientX);
      const move = (e) => apply(e.clientX);
      const end = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
        store.setBrightness(tile.id, pct);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    };

    const onBrightnessKey = (tile) => (event) => {
      const delta =
        event.key === "ArrowRight" || event.key === "ArrowUp"
          ? 5
          : event.key === "ArrowLeft" || event.key === "ArrowDown"
            ? -5
            : 0;
      if (!delta) return;
      event.preventDefault();
      store.setBrightness(tile.id, tile.pct + delta);
    };

    // Brightness tiles keep the on/off toggle (on the switch), and while the
    // light is on swap the stat line for a draggable fill bar; everything else
    // is the standard whole-tile on/off toggle.
    const renderTile = (tile) =>
      tile.brightness ? (
        <div class="tile" key={tile.id}>
          <div class="row-between">
            <div class={["ic", tile.on ? "on" : "off"]}>
              <Icon name={tile.icon} fill={tile.fill} />
            </div>
            <button
              type="button"
              class={["switch", { on: tile.on }]}
              aria-label={`Toggle ${tile.name}`}
              onClick={() => store.toggleTile(tile.id)}
            >
              <span class="knob"></span>
            </button>
          </div>
          <div style="display:flex;flex-direction:column;gap:7px">
            <div class="row-between">
              <div class="name">{tile.name}</div>
              {tile.on && <span class="pct">{tile.pct}%</span>}
            </div>
            {tile.on ? (
              <div
                class="brightness-slider"
                role="slider"
                tabindex="0"
                aria-label={`${tile.name} brightness`}
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={tile.pct}
                onPointerdown={onBrightnessPointer(tile)}
                onKeydown={onBrightnessKey(tile)}
              >
                <div class="track">
                  <div class="fill" style={`width:${tile.pct}%`}></div>
                </div>
              </div>
            ) : (
              <div class="stat">{tile.statOff}</div>
            )}
          </div>
        </div>
      ) : (
        <div class="tile" key={tile.id} onClick={() => store.toggleTile(tile.id)}>
          <div class="row-between">
            <div class={["ic", tile.on ? "on" : "off", { spin: tile.spin && tile.on }]}>
              <Icon name={tile.icon} fill={tile.fill} />
            </div>
            <button
              type="button"
              class={["switch", { on: tile.on }]}
              aria-label={`Toggle ${tile.name}`}
            >
              <span class="knob"></span>
            </button>
          </div>
          <div>
            <div class="name">{tile.name}</div>
            <div class="stat">{tile.on ? tile.statOn : tile.statOff}</div>
          </div>
        </div>
      );

    // The sparkline behind a quick-stat tile: the history series normalised
    // into a 100×30 viewBox (preserveAspectRatio=none stretches it to the
    // tile), with a little headroom/footroom so the line never kisses the
    // tile edges. Needs at least two points to draw a line.
    const sparkPoints = (history) => {
      if (!Array.isArray(history) || history.length < 2) return null;
      const min = Math.min(...history);
      const span = Math.max(...history) - min || 1;
      const stepX = 100 / (history.length - 1);
      return history
        .map((v, i) => `${(i * stepX).toFixed(2)},${(27 - ((v - min) / span) * 24).toFixed(2)}`)
        .join(" ");
    };

    // Read-only quick-stat tile: icon top-left, big value + unit and the
    // label stacked in the top-right corner, so the sensor's history line
    // graph across the bottom of the tile stays clear of the text (the SVG is
    // hidden from screen readers; the value is the data).
    const renderStat = (stat) => {
      const points = sparkPoints(stat.history);
      return (
        <div class="tile stat-tile" key={stat.id}>
          {points && (
            <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
              <polygon class="area" points={`0,30 ${points} 100,30`} />
              <polyline class="line" points={points} vector-effect="non-scaling-stroke" />
            </svg>
          )}
          <div class="row-between">
            <div class="ic on">
              <Icon name={stat.icon} fill={stat.fill} />
            </div>
            <div class="statmeta">
              <div class="val">
                {stat.value == null ? "—" : Number(stat.value).toFixed(stat.decimals)}
                {stat.unit && <span class="unit">{stat.unit}</span>}
              </div>
              <div class="name">{stat.name}</div>
            </div>
          </div>
        </div>
      );
    };

    return () => (
      <section class="screen" id="screen-home">
        <div class="row-between" style="padding-top:4px">
          <div>
            <div class="eyebrow">Good evening</div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Welcome home
            </div>
          </div>
          <Avatar />
        </div>

        {/* scenes */}
        <div class="chiprow" ref={chiprow}>
          {homeChips.map((item) => (
            <button
              key={item.id}
              type="button"
              class={["chip", { active: scene.value === item.id || runningScenes.value[item.id] }]}
              onClick={() => store.activateScene(item.id)}
            >
              <Icon name={item.icon} />
              {item.label}
            </button>
          ))}
        </div>

        {/* climate hero */}
        <div class="card climate-hero" style="border-radius:24px; padding: 14px 18px;">
          <div style="flex: 1; min-width: 0;">
            <div class="label">
              <Icon name={hvac.value.icon} fill />
              {hvac.value.text}
            </div>
            <div class="temp">{currentTemp.value}°</div>
            <div class="sub">Indoor temp · {climateArea.value}</div>
          </div>
          <div class="thermo-dial" onPointerdown={onThermostatPointer}>
            <svg viewBox="0 0 100 100">
              <defs>
                <linearGradient id="thermostat-gradient" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="oklch(0.7 0.09 230)" />
                  <stop offset="60%" stop-color="oklch(0.82 0.1 90)" />
                  <stop offset="100%" stop-color="oklch(0.65 0.15 40)" />
                </linearGradient>
              </defs>
              <path
                class="dial-track-bg"
                d="M 21.72 78.28 A 40 40 0 1 1 78.28 78.28"
                fill="none"
                stroke-width="6.5"
                stroke-linecap="round"
              />
              <path
                class="dial-track-active"
                d="M 21.72 78.28 A 40 40 0 1 1 78.28 78.28"
                fill="none"
                stroke-width="6.5"
                stroke-linecap="round"
                style={{ strokeDashoffset: 188.5 * (1 - dialPct.value) }}
              />
              <circle
                class="dial-handle"
                cx={dialHandleCoords.value.cx}
                cy={dialHandleCoords.value.cy}
                r="5"
              />
            </svg>
            <div class="dial-face">
              <span class="target-val">{setTemp.value}°</span>
              <span class="status-lbl">{hvac.value.text}</span>
            </div>
          </div>
        </div>

        {/* running now */}
        <div class="row-between" style="margin-top:2px">
          <span class="section-head">Running now</span>
          <span class="section-link">See all</span>
        </div>
        <div class="list">
          {(display.value.media_now_playing_art ||
            display.value.media_now_playing_title ||
            display.value.media_now_playing_source ||
            display.value.media_play_state) && (
            <div class="listrow">
              {display.value.media_now_playing_art && (
                <div class="thumb">
                  {mediaArt.value ? <img src={mediaArt.value} alt="" /> : <span>art</span>}
                </div>
              )}
              <div class="meta">
                {display.value.media_now_playing_title && (
                  <div
                    class={["t", "marquee", { "is-scrolling": titleScrolling.value }]}
                    ref={titleBox}
                  >
                    <span class="marquee__inner" ref={titleInner}>
                      {mediaTitle.value}
                    </span>
                  </div>
                )}
                {display.value.media_now_playing_source && <div class="s">{mediaSource.value}</div>}
              </div>
              {display.value.media_play_state && (
                <div class="media-ctrls">
                  <Icon name="skip_previous" />
                  <button
                    type="button"
                    class="playbtn"
                    aria-label="Play or pause"
                    onClick={() => store.toggleMediaPlayer()}
                  >
                    <Icon name={mediaState.value === "playing" ? "pause" : "play_arrow"} fill />
                  </button>
                  <Icon name="skip_next" />
                </div>
              )}
            </div>
          )}
          {(display.value.front_door_lock_state || display.value.front_door_last_changed) && (
            <div class="listrow">
              <div class="iconcell">
                <Icon name="lock" fill />
              </div>
              <div class="meta">
                <div class="t">Front door</div>
                <div class="s">
                  {display.value.front_door_lock_state && <span>Locked</span>}
                  {display.value.front_door_lock_state &&
                    display.value.front_door_last_changed &&
                    " · "}
                  {display.value.front_door_last_changed && <span>2m ago</span>}
                </div>
              </div>
              {display.value.front_door_lock_state && <div class="badge">Secured</div>}
            </div>
          )}
        </div>

        {/* quick controls */}
        <div class="row-between" style="margin-top:2px">
          <span class="section-head">Quick controls</span>
          <span class="section-link accent">All devices</span>
        </div>
        <div class="tiles">{tiles.value.map(renderTile)}</div>

        {/* quick stats */}
        {stats.value.length > 0 && (
          <>
            <div class="row-between" style="margin-top:2px">
              <span class="section-head">Quick stats</span>
            </div>
            <div class="tiles">{stats.value.map(renderStat)}</div>
          </>
        )}
      </section>
    );
  },
});
