import { computed, defineComponent, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import { isClimateTargetWired, useDashboardStore } from "../stores/dashboard.js";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { hvacLabel } from "../services/hvacLabel.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { useDragScroll } from "../composables/useDragScroll.js";
import { useMarquee } from "../composables/useMarquee.js";
import { usePointerDrag } from "../composables/usePointerDrag.js";
import { homeChips, homeMediaSources, homeRuntime } from "../data/homeSpec.js";
import { securityZones } from "../data/securitySpec.js";
import Icon from "../components/Icon.jsx";
import MediaDialog from "../components/MediaDialog.jsx";
import Avatar from "../components/Avatar.jsx";
import StatTile from "../components/StatTile.jsx";
import ThermostatDial from "../components/ThermostatDial.jsx";

const doorIds = securityZones.filter((zone) => zone.homeWarning).map((zone) => zone.id);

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
      if (openDoors.length === 0) return "";
      if (openDoors.length === 1) return `${openDoors[0].name} is open`;
      if (openDoors.length === 2) return `${openDoors[0].name} and ${openDoors[1].name} are open`;
      return `${openDoors.length} doors are open`;
    });
    const player = ref(null);
    const mediaEntity = homeRuntime.mediaPlayer.state.entity ?? "";
    const chiprow = useDragScroll();
    const {
      container: titleBox,
      content: titleInner,
      overflowing: titleScrolling,
    } = useMarquee(mediaTitle);

    const hvac = computed(() => hvacLabel(climateAction.value));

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

    // The quick-stat sparklines (and event back-fill) read /api/history, which
    // is heavier than the shared states dump, so they refresh on their own
    // slower cadence.
    usePollWhileVisible(() => store.refreshStatsHistory(), 300000);

    // Keep relative timestamps on event stat tiles ticking while visible.
    const now = ref(new Date());
    usePollWhileVisible(() => {
      now.value = new Date();
    }, 60000);

    // Drag/click a tile's fill bar to set its brightness or speed: visual only
    // while dragging, written to HA on release, and put back if the browser
    // takes the gesture or the view unmounts mid-drag.
    const startDrag = usePointerDrag();
    const onLevelPointer = (tile) => (event) => {
      const el = event.currentTarget;
      let pct = 0;
      const apply = (clientX) => {
        const rect = el.getBoundingClientRect();
        const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
        pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
        store.previewLevel(tile.id, pct);
      };
      const started = startDrag(event, {
        move: (e) => apply(e.clientX),
        end: () => store.setLevel(tile.id, pct),
        cancel: () => store.cancelLevelPreview(tile.id),
      });
      if (started) apply(event.clientX);
    };

    const onLevelKey = (tile) => (event) => {
      const delta =
        event.key === "ArrowRight" || event.key === "ArrowUp"
          ? 5
          : event.key === "ArrowLeft" || event.key === "ArrowDown"
            ? -5
            : 0;
      if (!delta) return;
      event.preventDefault();
      store.setLevel(tile.id, tile.pct + delta);
    };

    // Tiles with a level (dimmable lights, fans) keep the on/off toggle on the
    // switch, and while on swap the stat line for a draggable fill bar;
    // everything else is the standard whole-tile on/off toggle.
    const renderTile = (tile) =>
      tile.level ? (
        <div class="tile" key={tile.id}>
          <div class="row-between">
            <div class={["ic", tile.on ? "on" : "off", { spin: tile.spin && tile.on }]}>
              <Icon name={tile.icon} fill={tile.fill} />
            </div>
            <button
              type="button"
              class={["switch", { on: tile.on }]}
              role="switch"
              aria-checked={tile.on ? "true" : "false"}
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
                aria-label={`${tile.name} ${tile.level.name}`}
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={tile.pct}
                onPointerdown={onLevelPointer(tile)}
                onKeydown={onLevelKey(tile)}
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
              role="switch"
              aria-checked={tile.on ? "true" : "false"}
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
            {hvac.value && (
              <div class="label">
                <Icon name={hvac.value.icon} fill />
                {hvac.value.text}
              </div>
            )}
            <div class="temp">{currentTemp.value === null ? "—" : <>{currentTemp.value}°</>}</div>
            <div class="sub">Average house temp</div>
          </div>
          {isClimateTargetWired() && <ThermostatDial statusLabel={hvac.value?.text} />}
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
                  <button
                    type="button"
                    class="skipbtn"
                    aria-label="Previous track"
                    onClick={() => store.controlMedia("media_previous_track")}
                  >
                    <Icon name="skip_previous" />
                  </button>
                  <button
                    type="button"
                    class="playbtn"
                    aria-label={mediaState.value === "playing" ? "Pause" : "Play"}
                    onClick={() => store.toggleMediaPlayer()}
                  >
                    <Icon name={mediaState.value === "playing" ? "pause" : "play_arrow"} fill />
                  </button>
                  <button
                    type="button"
                    class="skipbtn"
                    aria-label="Next track"
                    onClick={() => store.controlMedia("media_next_track")}
                  >
                    <Icon name="skip_next" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* quick controls */}
        <div class="row-between" style="margin-top:2px">
          <span class="section-head">Quick controls</span>
        </div>
        <div class="tiles">{tiles.value.map(renderTile)}</div>

        {/* quick stats */}
        {stats.value.length > 0 && (
          <>
            <div class="row-between" style="margin-top:2px">
              <span class="section-head">Quick stats</span>
            </div>
            <div class="tiles">
              {stats.value.map((stat) => (
                <StatTile key={stat.id} stat={stat} now={now.value} />
              ))}
            </div>
          </>
        )}
      </section>
    );
  },
});
