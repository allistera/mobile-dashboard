import { defineComponent, onMounted, onUnmounted } from "vue";
import { storeToRefs } from "pinia";
import { useDashboardStore } from "../stores/dashboard.js";
import { useDragScroll } from "../composables/useDragScroll.js";
import Icon from "../components/Icon.jsx";

const scenes = [
  { id: "home", icon: "home", label: "Home" },
  { id: "night", icon: "bedtime", label: "Night" },
  { id: "movie", icon: "movie", label: "Movie" },
  { id: "away", icon: "logout", label: "Away" },
];

export default defineComponent({
  name: "HomeView",
  setup() {
    const store = useDashboardStore();
    const { scene, setTemp, currentTemp, isPlaying, tiles } = storeToRefs(store);
    const chiprow = useDragScroll();

    // Pull the live climate values from Home Assistant, then refresh them
    // periodically so the hero numbers track the real readings.
    onMounted(() => {
      const refresh = () => {
        store.fetchCurrentTemp();
        store.fetchSetTemp();
      };
      refresh();
      const timer = setInterval(refresh, 30000);
      onUnmounted(() => clearInterval(timer));
    });

    const renderTile = (tile) => (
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
              class={["chip", { active: scene.value === item.id }]}
              onClick={() => store.setScene(item.id)}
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
              <Icon name="mode_heat" fill />
              HEATING
            </div>
            <div class="temp">{currentTemp.value}°</div>
            <div class="sub">Set to {setTemp.value}° · Living Room</div>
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
          <div class="listrow">
            <div class="thumb">
              <span>art</span>
            </div>
            <div class="meta">
              <div class="t">Golden Hour</div>
              <div class="s">Kitchen speakers</div>
            </div>
            <div class="media-ctrls">
              <Icon name="skip_previous" />
              <button
                type="button"
                class="playbtn"
                aria-label="Play or pause"
                onClick={() => store.toggleMedia()}
              >
                <Icon name={isPlaying.value ? "pause" : "play_arrow"} fill />
              </button>
              <Icon name="skip_next" />
            </div>
          </div>
          <div class="listrow">
            <div class="iconcell">
              <Icon name="lock" fill />
            </div>
            <div class="meta">
              <div class="t">Front door</div>
              <div class="s">Locked · 2m ago</div>
            </div>
            <div class="badge">Secured</div>
          </div>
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
