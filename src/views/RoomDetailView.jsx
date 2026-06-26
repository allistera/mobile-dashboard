import { defineComponent, ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { findRoom } from "../data/rooms.js";
import { useEscape } from "../composables/useEscape.js";
import Icon from "../components/Icon.jsx";

const warmths = ["Warm", "Neutral", "Cool"];

const moods = [
  {
    id: "relax",
    label: "Relax",
    style: "background:linear-gradient(140deg,oklch(0.82 0.09 65),oklch(0.68 0.14 38))",
  },
  {
    id: "focus",
    label: "Focus",
    style: "background:linear-gradient(140deg,oklch(0.84 0.06 230),oklch(0.72 0.09 255))",
  },
  {
    id: "movie",
    label: "Movie",
    style: "background:linear-gradient(140deg,oklch(0.5 0.13 320),oklch(0.36 0.11 300))",
  },
  {
    id: "bright",
    label: "Bright",
    light: true,
    style: "background:linear-gradient(140deg,oklch(0.93 0.05 95),oklch(0.85 0.08 80))",
  },
];

const lights = [
  {
    id: "ceiling",
    icon: "light",
    fill: true,
    on: true,
    name: "Ceiling",
    value: "70%",
    width: "70%",
  },
  {
    id: "lamp",
    icon: "floor_lamp",
    fill: true,
    on: true,
    name: "Floor lamp",
    value: "40%",
    width: "40%",
  },
  {
    id: "accent",
    icon: "lightbulb",
    fill: false,
    on: false,
    name: "Accent strip",
    value: "Off",
    width: "0%",
    dim: true,
  },
];

export default defineComponent({
  name: "RoomDetailView",
  setup() {
    const route = useRoute();
    const router = useRouter();
    const store = useDashboardStore();

    const room = computed(() => findRoom(route.params.id));
    const warmth = ref("Warm");
    const mood = ref("relax");

    const close = () => router.push("/rooms");
    useEscape(close);

    return () => (
      <section id="screen-room">
        <div class="detail-scroll">
          {/* hero */}
          <div class="hero">
            <span class="tag">{room.value.name.toLowerCase()} — wide shot</span>
            <div class="scrim"></div>
            <div class="topctrls">
              <button type="button" class="glassbtn" aria-label="Back" onClick={close}>
                <Icon name="arrow_back" />
              </button>
              <button type="button" class="glassbtn" aria-label="More">
                <Icon name="more_horiz" />
              </button>
            </div>
            <div class="title">
              <div class="name">{room.value.name}</div>
              <div class="sub">{room.value.detailSub}</div>
            </div>
          </div>

          {/* sheet */}
          <div class="sheet">
            {/* dial */}
            <div class="dial">
              <div class="handle"></div>
              <div class="face">
                <Icon name="wb_incandescent" fill />
                <span class="val">70%</span>
                <span class="cap">Brightness</span>
              </div>
            </div>

            {/* warmth segmented */}
            <div class="segmented">
              {warmths.map((option) => (
                <button
                  key={option}
                  type="button"
                  class={["seg", { active: warmth.value === option }]}
                  onClick={() => (warmth.value = option)}
                >
                  {option === "Warm" && <span class="swatch"></span>}
                  {option}
                </button>
              ))}
            </div>

            {/* moods */}
            <div>
              <div class="row-between" style="margin-bottom:10px">
                <span class="section-head">Moods</span>
                <span class="section-link">Edit</span>
              </div>
              <div class="moods">
                {moods.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    class={["mood", { light: item.light, active: mood.value === item.id }]}
                    style={item.style}
                    onClick={() => (mood.value = item.id)}
                  >
                    <span>{item.label}</span>
                    <div class="check">
                      <Icon name="check" />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* lights group */}
            <div class="group">
              <div class="ghead">
                <span class="gt">Lights</span>
                <span class="gc">3 fixtures</span>
              </div>
              {lights.map((light) => (
                <div class="devrow" key={light.id}>
                  <div class={["ic", light.on ? "on" : "off"]}>
                    <Icon name={light.icon} fill={light.fill} />
                  </div>
                  <div class="body">
                    <div class="line">
                      <span class={["nm", { dim: light.dim }]}>{light.name}</span>
                      <span class={["vl", { dim: light.dim }]}>{light.value}</span>
                    </div>
                    <div
                      class="track"
                      style={light.dim ? "background:oklch(0.92 0.012 80)" : undefined}
                    >
                      {!light.dim && <div class="fill" style={`width:${light.width}`}></div>}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* climate */}
            <div class="climate-card">
              <div class="top">
                <div>
                  <div class="label">
                    <Icon name="mode_heat" fill />
                    HEATING
                  </div>
                  <div class="target">Target {store.setTemp}°</div>
                </div>
                <div class="big">{store.setTemp}°</div>
              </div>
              <div class="tempbar">
                <div class="knob"></div>
              </div>
            </div>

            {/* media */}
            <div class="media-card">
              <div
                class="thumb"
                style="width:50px;height:50px;border-radius:13px;display:grid;place-items:center;background:repeating-linear-gradient(45deg,oklch(0.78 0.04 320) 0 8px,oklch(0.72 0.06 318) 8px 16px)"
              >
                <span style="font-family:ui-monospace,monospace;font-size:8px;color:#fff;opacity:.85">
                  art
                </span>
              </div>
              <div class="meta" style="flex:1;min-width:0">
                <div
                  class="t"
                  style="font-size:14px;font-weight:600;color:var(--ink-card);white-space:nowrap;overflow:hidden;text-overflow:ellipsis"
                >
                  Golden Hour
                </div>
                <div class="s" style="font-size:12px;color:var(--muted2);margin-top:1px">
                  Sonos · Living Room
                </div>
              </div>
              <div class="media-ctrls">
                <button
                  type="button"
                  class="playbtn"
                  aria-label="Play or pause"
                  onClick={() => store.toggleMedia()}
                >
                  <Icon name={store.isPlaying ? "pause" : "play_arrow"} fill />
                </button>
              </div>
            </div>

            {/* shades */}
            <div class="shades-card">
              <div
                class="ic off"
                style="width:38px;height:38px;border-radius:12px;background:var(--tile-neutral);color:var(--text);display:grid;place-items:center;flex-shrink:0"
              >
                <Icon name="blinds" />
              </div>
              <div class="body" style="flex:1;min-width:0">
                <div
                  class="line"
                  style="display:flex;justify-content:space-between;align-items:center"
                >
                  <span class="nm" style="font-size:13.5px;font-weight:600;color:var(--ink-card)">
                    Shades
                  </span>
                  <span class="vl" style="font-size:12px;font-weight:600;color:oklch(0.5 0.012 60)">
                    60% open
                  </span>
                </div>
                <div class="track" style="margin-top:7px">
                  <div class="fill" style="width:60%"></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* bottom action bar */}
        <div class="actionbar">
          <button type="button" class="act ghost" onClick={close}>
            <Icon name="power_settings_new" />
            All off
          </button>
          <button type="button" class="act primary">
            <Icon name="auto_awesome" fill />
            Scenes
          </button>
        </div>
      </section>
    );
  },
});
