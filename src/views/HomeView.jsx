import { computed, defineComponent, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import { useDashboardStore } from "../stores/dashboard.js";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { useDragScroll } from "../composables/useDragScroll.js";
import { useMarquee } from "../composables/useMarquee.js";
import { homeChips, homeMediaSources, homeRuntime } from "../data/homeSpec.js";
import Icon from "../components/Icon.jsx";
import MediaDialog from "../components/MediaDialog.jsx";
import Avatar from "../components/Avatar.jsx";
import ThermostatDial from "../components/ThermostatDial.jsx";

const doorIds = ["zones_front_door", "zones_back_door"];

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
    const router = useRouter();
    const store = useDashboardStore();
    const {
      scene,
      runningScenes,
      currentTemp,
      climateAction,
      mediaTitle,
      mediaSource,
      mediaArt,
      mediaState,
      display,
      tiles,
      stats,
    } = storeToRefs(store);
    const doorWarning = computed(() => {
      const openDoors = store.zones.filter((zone) => doorIds.includes(zone.id) && zone.open);
      if (openDoors.length === 2) return "Front and back doors are open";
      return openDoors.length ? `${openDoors[0].name} is open` : "";
    });
    const player = ref(null);
    const mediaEntity = homeRuntime.mediaPlayer.state.entity ?? "";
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
    // One shared /api/states dump feeds every element; if it fails the
    // actions fall back to their own per-entity fetches (and fail silently).
    // While the live socket is up, pushes keep these elements current and the
    // poll only reconciles every few minutes.
    usePollWhileVisible(
      async () => {
        const map = await fetchStatesMap().catch(() => null);
        store.fetchOutdoorTemp(map);
        store.fetchCurrentTemp(map);
        store.fetchSetTemp(map);
        store.fetchClimateStatus(map);
        store.fetchMedia(map);
        for (const id of doorIds) store.fetchZone(id, map);
        store.refreshTiles(map);
        store.refreshStats(map);
        store.fetchSceneStates(map);
      },
      30000,
      { liveMs: LIVE_RECONCILE_MS },
    ); // pushes keep these current while live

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
            <div class="eyebrow">
              {display.value.outdoor_temperature && store.outdoorTemp && (
                <span class="outdoor-temp">
                  It's&nbsp;
                  <strong>
                    {store.outdoorTemp.value.toFixed(1)}
                    {store.outdoorTemp.unit}
                  </strong>{" "}
                  outside
                </span>
              )}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Welcome home
            </div>
            {doorWarning.value && (
              <div class="door-warning" role="alert">
                {doorWarning.value}
              </div>
            )}
          </div>
          <button
            type="button"
            class="avatar-btn"
            aria-label="Settings"
            onClick={() => router.push("/profile")}
          >
            <Avatar />
          </button>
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
            <div class="sub">Average house temp</div>
          </div>
          <ThermostatDial statusLabel={hvac.value.text} />
        </div>

        {/* running now */}
        <div class="row-between" style="margin-top:2px">
          <span class="section-head">Running now</span>
          {/* the full door/alarm/command history */}
          <RouterLink to="/events" class="section-link">
            See all
          </RouterLink>
        </div>
        <div class="list">
          {(display.value.media_now_playing_art ||
            display.value.media_now_playing_title ||
            display.value.media_now_playing_source ||
            display.value.media_play_state) && (
            <div class="listrow media-opener">
              <button
                class="media-hit"
                type="button"
                aria-label="Open media player"
                aria-haspopup="dialog"
                onClick={() => player.value.open()}
              />
              <MediaDialog
                ref={player}
                entityId={mediaEntity}
                sources={homeMediaSources}
                details={store.mediaDetails}
                state={mediaState.value}
                title={mediaTitle.value}
                art={mediaArt.value}
                source={mediaSource.value}
                onToggle={() => store.toggleMediaPlayer()}
                onControl={(service, data) => store.controlMedia(service, data)}
              />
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
