import { defineComponent, ref, computed, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { findRoom, rooms } from "../data/rooms.js";
import { useEscape } from "../composables/useEscape.js";
import {
  callService,
  fetchState,
  fetchStatesMap,
  resolveImageUrl,
} from "../services/homeAssistant.js";
import Icon from "../components/Icon.jsx";

const warmths = ["Warm", "Neutral", "Cool"];

/* Dial geometry: the conic gradient's coloured arc starts at 218° (from the
   top, clockwise) and sweeps 252°, so 0% brightness = 218° and 100% = 110°. */
const DIAL_START_DEG = 218;
const DIAL_SWEEP_DEG = 252;
const DIAL_GUARD_MS = 6000; // ignore polled state briefly after a drag
const DIAL_POLL_MS = 30000;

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

/* Read an entity from a pre-fetched states map, falling back to a live GET —
   lets the whole screen refresh from one /api/states call. */
function stateFrom(map, entityId) {
  if (map) {
    const state = map[entityId];
    return state ? Promise.resolve(state) : Promise.reject(new Error(`${entityId} missing`));
  }
  return fetchState(entityId);
}

/* "livingroom  floor lamps" → "Livingroom Floor Lamps" — light names come
   from HA friendly names, which are inconsistently cased and spaced. */
function titleCase(text) {
  return String(text)
    .replaceAll(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/* Icon per secondary light, guessed from its entity id. */
function lightIcon(entityId) {
  if (/lamp/i.test(entityId)) return "floor_lamp";
  if (/strip|backlight|gradient/i.test(entityId)) return "fluorescent";
  return "lightbulb";
}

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

    // A mistyped /rooms/:id would otherwise silently render the first room.
    if (!rooms.some((entry) => entry.id === route.params.id)) {
      router.replace("/rooms");
    }

    /* --- dial: primary-light brightness + room temperature ------------- */
    const dialEl = ref(null);
    const dialPct = ref(70); // design placeholder until the light reports in
    const roomTemp = ref(null); // °C from temp_sensor; null → show brightness
    const dragging = ref(false);
    let dialEditedAt = 0;

    // Pull the primary light's brightness and the room temperature; the drag
    // guard keeps a poll from snapping the dial back mid-adjustment.
    const refreshDial = async (map) => {
      const { primaryLight, tempSensor } = room.value;
      if (tempSensor) {
        try {
          const state = await stateFrom(map, tempSensor);
          const value = Number(state.state);
          if (Number.isFinite(value)) roomTemp.value = value;
        } catch {
          // not connected / offline — keep current value
        }
      }
      if (primaryLight) {
        try {
          const state = await stateFrom(map, primaryLight);
          if (dragging.value || Date.now() - dialEditedAt < DIAL_GUARD_MS) return;
          if (state.state === "on") {
            const brightness = Number(state.attributes?.brightness);
            dialPct.value = Number.isFinite(brightness)
              ? Math.max(1, Math.round((brightness / 255) * 100))
              : 100;
          } else {
            dialPct.value = 0;
          }
        } catch {
          // not connected / offline — keep current value
        }
      }
    };

    onMounted(() => {
      const refresh = async () => {
        const map = await fetchStatesMap().catch(() => null);
        refreshDial(map);
        refreshSecondary(map);
        refreshMedia(map);
      };
      refresh();
      const timer = setInterval(refresh, DIAL_POLL_MS);
      onUnmounted(() => clearInterval(timer));
    });

    /* Convert a pointer position to a % along the dial's coloured arc. */
    const pctFromPointer = (event) => {
      const rect = dialEl.value.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const angle = (Math.atan2(dx, -dy) * (180 / Math.PI) + 360) % 360;
      const along = (angle - DIAL_START_DEG + 360) % 360;
      if (along <= DIAL_SWEEP_DEG) return Math.round((along / DIAL_SWEEP_DEG) * 100);
      // in the dead zone at the bottom — snap to the nearest end
      return along < DIAL_SWEEP_DEG + (360 - DIAL_SWEEP_DEG) / 2 ? 100 : 0;
    };

    const onDialDown = (event) => {
      if (!room.value.primaryLight) return; // unwired room — dial is display-only
      dragging.value = true;
      dialEditedAt = Date.now();
      dialPct.value = pctFromPointer(event);
      event.currentTarget.setPointerCapture(event.pointerId);
    };
    const onDialMove = (event) => {
      if (!dragging.value) return;
      dialEditedAt = Date.now();
      dialPct.value = pctFromPointer(event);
    };
    const onDialUp = () => {
      if (!dragging.value) return;
      dragging.value = false;
      dialEditedAt = Date.now();
      const pct = dialPct.value;
      callService(
        "light",
        pct > 0 ? "turn_on" : "turn_off",
        pct > 0
          ? { entity_id: room.value.primaryLight, brightness_pct: pct }
          : { entity_id: room.value.primaryLight },
      ).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    };

    // Centre readout: the room temperature by default; brightness while
    // dragging (live feedback) or when the room has no temperature sensor.
    const showTemp = computed(() => !dragging.value && roomTemp.value != null);
    const handleAngle = computed(() => DIAL_START_DEG + (dialPct.value / 100) * DIAL_SWEEP_DEG);

    /* --- lights group: the room's secondary_lights ---------------------- */
    const secLights = ref(
      room.value.secondaryLights.map((entity) => ({
        entity,
        name: titleCase(entity.split(".")[1].replaceAll("_", " ")),
        icon: lightIcon(entity),
        on: false,
        pct: 0,
      })),
    );
    const lightEditedAt = {}; // entity → timestamp of the last local toggle

    const refreshSecondary = (map) => {
      for (const light of secLights.value) {
        stateFrom(map, light.entity)
          .then((state) => {
            light.name = titleCase(state.attributes?.friendly_name ?? light.name);
            if (Date.now() - (lightEditedAt[light.entity] ?? 0) < DIAL_GUARD_MS) return;
            light.on = state.state === "on";
            const brightness = Number(state.attributes?.brightness);
            light.pct = light.on
              ? Number.isFinite(brightness)
                ? Math.max(1, Math.round((brightness / 255) * 100))
                : 100
              : 0;
          })
          .catch(() => {
            // not connected / offline — keep current values
          });
      }
    };

    /* --- media card: the room's media_player (only when defined) -------- */
    const media = ref({ title: "Nothing playing", source: "", art: "", playing: false });
    let mediaEditedAt = 0;

    const refreshMedia = async (map) => {
      if (!room.value.mediaPlayer) return;
      try {
        const state = await stateFrom(map, room.value.mediaPlayer);
        media.value.source = state.attributes?.friendly_name ?? room.value.mediaPlayer;
        media.value.title = state.attributes?.media_title ?? "Nothing playing";
        media.value.art = resolveImageUrl(state.attributes?.entity_picture);
        if (Date.now() - mediaEditedAt < DIAL_GUARD_MS) return;
        media.value.playing = state.state === "playing";
      } catch {
        // not connected / offline — keep current values
      }
    };

    /* Play/pause the room's player, optimistically flipping the icon. */
    const toggleRoomMedia = () => {
      media.value.playing = !media.value.playing;
      mediaEditedAt = Date.now();
      callService("media_player", "media_play_pause", {
        entity_id: room.value.mediaPlayer,
      }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    };

    /* "All off": turn off the primary + every secondary light in one call. */
    const allOff = () => {
      const targets = [room.value.primaryLight, ...room.value.secondaryLights].filter(Boolean);
      if (!targets.length) return;
      dialPct.value = 0;
      dialEditedAt = Date.now();
      for (const light of secLights.value) {
        light.on = false;
        light.pct = 0;
        lightEditedAt[light.entity] = Date.now();
      }
      callService("light", "turn_off", { entity_id: targets }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    };

    /* Drag (or arrow-key) a light row's bar to set its brightness. The bar
       previews locally while dragging; HA is written on release, same as the
       Home quick-control tiles. */
    const previewSecondary = (light, pct) => {
      light.pct = Math.min(100, Math.max(0, Math.round(pct)));
      light.on = light.pct > 0;
      lightEditedAt[light.entity] = Date.now();
    };
    const commitSecondary = (light) => {
      lightEditedAt[light.entity] = Date.now();
      callService(
        "light",
        light.pct > 0 ? "turn_on" : "turn_off",
        light.pct > 0
          ? { entity_id: light.entity, brightness_pct: light.pct }
          : { entity_id: light.entity },
      ).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    };
    const onLightBar = (light) => (event) => {
      const el = event.currentTarget;
      const apply = (clientX) => {
        const rect = el.getBoundingClientRect();
        const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
        previewSecondary(light, ratio * 100);
      };
      el.setPointerCapture?.(event.pointerId);
      apply(event.clientX);
      const move = (e) => apply(e.clientX);
      const end = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
        commitSecondary(light);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    };
    const onLightKey = (light) => (event) => {
      const delta =
        event.key === "ArrowRight" || event.key === "ArrowUp"
          ? 5
          : event.key === "ArrowLeft" || event.key === "ArrowDown"
            ? -5
            : 0;
      if (!delta) return;
      event.preventDefault();
      previewSecondary(light, light.pct + delta);
      commitSecondary(light);
    };

    /* Tap a light row to toggle it, optimistically. */
    const toggleSecondary = (light) => {
      light.on = !light.on;
      if (!light.on) light.pct = 0;
      lightEditedAt[light.entity] = Date.now();
      callService("light", light.on ? "turn_on" : "turn_off", {
        entity_id: light.entity,
      }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    };

    return () => (
      <section id="screen-room">
        <div class="detail-scroll">
          {/* hero — per-room scene from src/data/rooms.js */}
          <div class="hero" style={room.value.hero}>
            <div class="scrim"></div>
            <div class="topctrls">
              <button type="button" class="glassbtn" aria-label="Back" onClick={close}>
                <Icon name="arrow_back" />
              </button>
            </div>
            <div class="title">
              <div class="name">{room.value.name}</div>
              <div class="sub">{room.value.detailSub}</div>
            </div>
          </div>

          {/* sheet */}
          <div class="sheet">
            {/* dial — drag around the ring to set the primary light */}
            <div
              class="dial"
              ref={dialEl}
              style={room.value.primaryLight ? "touch-action:none" : undefined}
              onPointerdown={onDialDown}
              onPointermove={onDialMove}
              onPointerup={onDialUp}
              onPointercancel={onDialUp}
            >
              <div class="handle-arm" style={`transform:rotate(${handleAngle.value}deg)`}>
                <div class="handle"></div>
              </div>
              <div class="face">
                <Icon name={showTemp.value ? "device_thermostat" : "wb_incandescent"} fill />
                <span class="val">
                  {showTemp.value
                    ? `${Math.round(roomTemp.value)}°`
                    : dialPct.value === 0 && !dragging.value
                      ? "Off"
                      : `${dialPct.value}%`}
                </span>
                <span class="cap">{showTemp.value ? "Temperature" : "Brightness"}</span>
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

            {/* lights group — the room's secondary_lights from rooms.yaml */}
            {secLights.value.length > 0 && (
              <div class="group">
                <div class="ghead">
                  <span class="gt">Lights</span>
                  <span class="gc">
                    {secLights.value.length} fixture{secLights.value.length === 1 ? "" : "s"}
                  </span>
                </div>
                {secLights.value.map((light) => (
                  <div class="devrow" key={light.entity}>
                    <button
                      type="button"
                      class={["ic", light.on ? "on" : "off"]}
                      aria-label={`Toggle ${light.name}`}
                      aria-pressed={light.on ? "true" : "false"}
                      onClick={() => toggleSecondary(light)}
                    >
                      <Icon name={light.icon} fill={light.on} />
                    </button>
                    <div class="body">
                      <div class="line">
                        <span class={["nm", { dim: !light.on }]}>{light.name}</span>
                        <span class={["vl", { dim: !light.on }]}>
                          {light.on ? `${light.pct}%` : "Off"}
                        </span>
                      </div>
                      <div
                        class="trackhit"
                        role="slider"
                        tabindex={0}
                        aria-label={`${light.name} brightness`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={light.pct}
                        onPointerdown={onLightBar(light)}
                        onKeydown={onLightKey(light)}
                      >
                        <div
                          class="track"
                          style={!light.on ? "background:oklch(0.92 0.012 80)" : undefined}
                        >
                          {light.on && <div class="fill" style={`width:${light.pct}%`}></div>}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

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

            {/* media — only rooms with a media_player in rooms.yaml */}
            {room.value.mediaPlayer && (
              <div class="media-card">
                <div
                  class="thumb"
                  style={`width:50px;height:50px;border-radius:13px;display:grid;place-items:center;overflow:hidden;${
                    media.value.art
                      ? ""
                      : "background:repeating-linear-gradient(45deg,oklch(0.78 0.04 320) 0 8px,oklch(0.72 0.06 318) 8px 16px)"
                  }`}
                >
                  {media.value.art ? (
                    <img
                      src={media.value.art}
                      alt=""
                      style="width:100%;height:100%;object-fit:cover"
                    />
                  ) : (
                    <span style="font-family:ui-monospace,monospace;font-size:8px;color:#fff;opacity:.85">
                      art
                    </span>
                  )}
                </div>
                <div class="meta" style="flex:1;min-width:0">
                  <div
                    class="t"
                    style="font-size:14px;font-weight:600;color:var(--ink-card);white-space:nowrap;overflow:hidden;text-overflow:ellipsis"
                  >
                    {media.value.title}
                  </div>
                  <div class="s" style="font-size:12px;color:var(--muted2);margin-top:1px">
                    {media.value.source || room.value.name}
                  </div>
                </div>
                <div class="media-ctrls">
                  <button
                    type="button"
                    class="playbtn"
                    aria-label="Play or pause"
                    onClick={toggleRoomMedia}
                  >
                    <Icon name={media.value.playing ? "pause" : "play_arrow"} fill />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* bottom action bar */}
        <div class="actionbar">
          <button type="button" class="act ghost" onClick={allOff}>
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
