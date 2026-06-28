import { computed, defineComponent, onMounted, onUnmounted } from "vue";
import { storeToRefs } from "pinia";
import { useDashboardStore } from "../stores/dashboard.js";
import { useDragScroll } from "../composables/useDragScroll.js";
import { useMarquee } from "../composables/useMarquee.js";
import Icon from "../components/Icon.jsx";

const scenes = [
  { id: "home", icon: "home", label: "Home" },
  { id: "night", icon: "bedtime", label: "Night" },
  { id: "movie", icon: "movie", label: "Movie" },
  { id: "away", icon: "logout", label: "Away" },
];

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

    // Pull the live home values from Home Assistant, then refresh them
    // periodically so the hero + running-now rows track real device state.
    onMounted(() => {
      const refresh = () => {
        store.fetchCurrentTemp();
        store.fetchSetTemp();
        store.fetchClimateStatus();
        store.fetchMedia();
        store.fetchLivingBrightness();
        store.fetchSceneStates();
      };
      refresh();
      const timer = setInterval(refresh, 30000);
      onUnmounted(() => clearInterval(timer));
    });

    // Drag/click the brightness bar to set the light's level. Pointer capture
    // keeps tracking the drag even if it leaves the bar; HA is written on
    // release (previewLivingBrightness is visual-only during the drag).
    const onBrightnessPointer = (event) => {
      const el = event.currentTarget;
      let pct = 0;
      const apply = (clientX) => {
        const rect = el.getBoundingClientRect();
        const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
        pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
        store.previewLivingBrightness(pct);
      };
      el.setPointerCapture?.(event.pointerId);
      apply(event.clientX);
      const move = (e) => apply(e.clientX);
      const end = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
        store.setLivingBrightness(pct);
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
      store.setLivingBrightness(tile.pct + delta);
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
              onClick={() => store.toggleLivingLight()}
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
                onPointerdown={onBrightnessPointer}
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
            <div class={["ic", tile.on ? "on" : "off"]}>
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

    return () => (
      <section class="screen" id="screen-home">
        <div class="row-between" style="padding-top:4px">
          <div>
            <div class="eyebrow">Good evening</div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Welcome home
            </div>
          </div>
          <div class="avatar">AA</div>
        </div>

        {/* scenes */}
        <div class="chiprow" ref={chiprow}>
          {scenes.map((item) => (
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
        <div class="card climate-hero" style="border-radius:24px">
          <div>
            <div class="label">
              <Icon name={hvac.value.icon} fill />
              {hvac.value.text}
            </div>
            <div class="temp">{currentTemp.value}°</div>
            <div class="sub">
              Set to {setTemp.value}° · {climateArea.value}
            </div>
          </div>
          <div class="stepper">
            <button
              type="button"
              class="stepbtn plus"
              aria-label="Increase temperature"
              onClick={() => store.nudgeTemp(1)}
            >
              <Icon name="add" />
            </button>
            <button
              type="button"
              class="stepbtn"
              aria-label="Decrease temperature"
              onClick={() => store.nudgeTemp(-1)}
            >
              <Icon name="remove" />
            </button>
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
        <div class="tiles">
          {tiles.value.slice(0, 4).map(renderTile)}

          {/* blinds (read-only percentage tile) */}
          <div class="tile">
            <div class="row-between">
              <div class="ic on">
                <Icon name="blinds" />
              </div>
              <span class="pct">60%</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:7px">
              <div class="name">Blinds</div>
              <div class="track">
                <div class="fill" style="width:60%"></div>
              </div>
            </div>
          </div>

          {tiles.value.slice(4).map(renderTile)}
        </div>
      </section>
    );
  },
});
