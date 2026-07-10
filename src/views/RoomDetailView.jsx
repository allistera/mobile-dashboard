import { defineComponent, ref, computed, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { findRoom, rooms } from "../data/rooms.js";
import { useEscape } from "../composables/useEscape.js";
import {
  ACTIVE_STATES,
  executeCommand,
  fetchState,
  fetchStatesMap,
  resolveImageUrl,
} from "../services/homeAssistant.js";
import { onStateChange } from "../services/haLive.js";
import { createOptimisticCommandRunner } from "../services/uiCommandReliability.js";
import Icon from "../components/Icon.jsx";
import PresenceBanner from "../components/PresenceBanner.jsx";
import RoomMediaCard from "../components/RoomMediaCard.jsx";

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
    const runOptimisticCommand = createOptimisticCommandRunner((message) => {
      store.lastCommandError = message;
    });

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
    let dialPreviewPct = dialPct.value;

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

    // Thermostat dial calculations
    const thermostatDialPct = computed(() => {
      const min = store.setTempMin || 15;
      const max = store.setTempMax || 25;
      return Math.min(1, Math.max(0, (store.setTemp - min) / (max - min)));
    });

    const thermostatDialHandleCoords = computed(() => {
      const angleRad = (225 + thermostatDialPct.value * 270) * (Math.PI / 180);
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

    onMounted(() => {
      const refresh = async () => {
        const map = await fetchStatesMap().catch(() => null);
        refreshDial(map);
        refreshSecondary(map);
        refreshMedia(map);
        refreshPresence(map);
      };
      refresh();
      const timer = setInterval(refresh, DIAL_POLL_MS);
      // live push: feed each event through the same refreshers as a
      // single-entity map — entities the map lacks just keep their values
      const unsubscribe = onStateChange((entityId, state) => {
        const mini = { [entityId]: state };
        refreshDial(mini);
        refreshSecondary(mini);
        refreshMedia(mini);
        refreshPresence(mini);
      });
      onUnmounted(() => {
        clearInterval(timer);
        unsubscribe();
      });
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
      if (!dragging.value) dialPreviewPct = dialPct.value;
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
      const previous = dialPreviewPct;
      runOptimisticCommand({
        keys: [room.value.primaryLight],
        execute: () =>
          executeCommand({
            domain: "light",
            service: pct > 0 ? "turn_on" : "turn_off",
            data:
              pct > 0
                ? { entity_id: room.value.primaryLight, brightness_pct: pct }
                : { entity_id: room.value.primaryLight },
            label: `Set ${room.value.name} brightness`,
          }),
        rollback: () => {
          dialPct.value = previous;
        },
        cancellationMessage: `${room.value.name} brightness command cancelled.`,
        failureMessage: `${room.value.name} brightness command failed.`,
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
        supportsColor: false,
        hsColor: null,
      })),
    );
    const lightEditedAt = {}; // entity → timestamp of the last local toggle

    const activeColorPicker = ref(null);
    const toggleColorPicker = (entityId) => {
      activeColorPicker.value = activeColorPicker.value === entityId ? null : entityId;
    };

    const colorPresets = [
      { name: "Red", hs: [0, 100] },
      { name: "Orange", hs: [30, 100] },
      { name: "Yellow", hs: [60, 100] },
      { name: "Green", hs: [120, 100] },
      { name: "Cyan", hs: [180, 100] },
      { name: "Blue", hs: [240, 100] },
      { name: "Purple", hs: [280, 100] },
      { name: "Warm White", hs: [30, 20] },
    ];

    const getColorWheelHandleStyle = (light) => {
      if (!light.hsColor) return { left: "50%", top: "50%" };
      const [h, s] = light.hsColor;
      const angle = h - 90;
      const angleRad = angle * (Math.PI / 180);
      const radius = 55; // 110px diameter, 55px radius
      const distance = (s / 100) * radius;
      const x = 55 + distance * Math.cos(angleRad);
      const y = 55 + distance * Math.sin(angleRad);
      return { left: `${x}px`, top: `${y}px` };
    };

    const onColorWheelPointer = (light, event) => {
      const previous = light.hsColor ? [...light.hsColor] : null;
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
      const radius = rect.width / 2;

      const apply = (clientX, clientY) => {
        const x = clientX - (rect.left + radius);
        const y = clientY - (rect.top + radius);

        const distance = Math.sqrt(x * x + y * y);
        const s = Math.min(1, distance / radius) * 100;

        let angle = Math.atan2(y, x) * (180 / Math.PI);
        let h = (angle + 90 + 360) % 360;

        const hRounded = Math.round(h);
        const sRounded = Math.round(s);

        light.hsColor = [hRounded, sRounded];
        lightEditedAt[light.entity] = Date.now();
      };

      el.setPointerCapture?.(event.pointerId);
      apply(event.clientX, event.clientY);

      const move = (e) => apply(e.clientX, e.clientY);
      const end = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
        const hsColor = light.hsColor;
        runOptimisticCommand({
          keys: [light.entity],
          execute: () =>
            executeCommand({
              domain: "light",
              service: "turn_on",
              data: { entity_id: light.entity, hs_color: hsColor },
              label: `Set ${light.name} colour`,
            }),
          rollback: () => {
            light.hsColor = previous;
          },
          cancellationMessage: `${light.name} colour command cancelled.`,
          failureMessage: `${light.name} colour command failed.`,
        });
      };

      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    };

    const setPresetColor = (light, hs) => {
      const previous = light.hsColor ? [...light.hsColor] : null;
      light.hsColor = hs;
      lightEditedAt[light.entity] = Date.now();
      runOptimisticCommand({
        keys: [light.entity],
        execute: () =>
          executeCommand({
            domain: "light",
            service: "turn_on",
            data: { entity_id: light.entity, hs_color: hs },
            label: `Set ${light.name} colour`,
          }),
        rollback: () => {
          light.hsColor = previous;
        },
        cancellationMessage: `${light.name} colour command cancelled.`,
        failureMessage: `${light.name} colour command failed.`,
      });
    };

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

            const modes = state.attributes?.supported_color_modes ?? [];
            light.supportsColor = modes.some((m) =>
              ["hs", "rgb", "xy", "rgbw", "rgbww"].includes(m),
            );
            if (light.supportsColor) {
              light.hsColor = state.attributes?.hs_color ?? null;
            }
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
      const previous = media.value.playing;
      media.value.playing = !media.value.playing;
      mediaEditedAt = Date.now();
      runOptimisticCommand({
        keys: [room.value.mediaPlayer],
        execute: () =>
          executeCommand({
            domain: "media_player",
            service: "media_play_pause",
            data: { entity_id: room.value.mediaPlayer },
            label: `Toggle ${room.value.name} media`,
          }),
        rollback: () => {
          media.value.playing = previous;
        },
        cancellationMessage: `${room.value.name} media command cancelled.`,
        failureMessage: `${room.value.name} media command failed.`,
      });
    };

    /* --- presence: check room occupancy --------------------------------- */
    const presenceDetected = ref(false);
    const presenceSensorName = ref("Presence");

    const refreshPresence = async (map) => {
      if (!room.value.presenceSensor) return;
      try {
        const state = await stateFrom(map, room.value.presenceSensor);
        presenceDetected.value = ACTIVE_STATES.has(state.state);
        presenceSensorName.value = state.attributes?.friendly_name ?? "Presence Detection";
      } catch {
        // not connected / offline
      }
    };

    /* "All off": turn off the primary + every secondary light in one call. */
    const allOff = () => {
      const targets = [room.value.primaryLight, ...room.value.secondaryLights].filter(Boolean);
      if (!targets.length) return;
      const previousDialPct = dialPct.value;
      const previousLights = new Map(
        secLights.value.map((light) => [light.entity, { on: light.on, pct: light.pct }]),
      );
      dialPct.value = 0;
      dialEditedAt = Date.now();
      for (const light of secLights.value) {
        light.on = false;
        light.pct = 0;
        lightEditedAt[light.entity] = Date.now();
      }
      runOptimisticCommand({
        keys: targets,
        execute: () =>
          executeCommand({
            domain: "light",
            service: "turn_off",
            data: { entity_id: targets },
            label: `Turn off all ${room.value.name} lights`,
          }),
        rollback: (latestKeys) => {
          if (latestKeys.has(room.value.primaryLight)) dialPct.value = previousDialPct;
          for (const light of secLights.value) {
            if (!latestKeys.has(light.entity)) continue;
            const previous = previousLights.get(light.entity);
            light.on = previous.on;
            light.pct = previous.pct;
          }
        },
        cancellationMessage: `${room.value.name} all-off command cancelled.`,
        failureMessage: `${room.value.name} all-off command failed.`,
      });
    };

    /* Drag (or arrow-key) a light row's bar to set its brightness. The bar
       previews locally while dragging; HA is written on release, same as the
       Home quick-control tiles. */
    const secondaryPreviews = {};
    const previewSecondary = (light, pct) => {
      secondaryPreviews[light.entity] ??= { on: light.on, pct: light.pct };
      light.pct = Math.min(100, Math.max(0, Math.round(pct)));
      light.on = light.pct > 0;
      lightEditedAt[light.entity] = Date.now();
    };
    const commitSecondary = (light) => {
      const previous = secondaryPreviews[light.entity] ?? { on: light.on, pct: light.pct };
      delete secondaryPreviews[light.entity];
      lightEditedAt[light.entity] = Date.now();
      const pct = light.pct;
      runOptimisticCommand({
        keys: [light.entity],
        execute: () =>
          executeCommand({
            domain: "light",
            service: pct > 0 ? "turn_on" : "turn_off",
            data:
              pct > 0
                ? { entity_id: light.entity, brightness_pct: pct }
                : { entity_id: light.entity },
            label: `Set ${light.name} brightness`,
          }),
        rollback: () => {
          light.on = previous.on;
          light.pct = previous.pct;
        },
        cancellationMessage: `${light.name} brightness command cancelled.`,
        failureMessage: `${light.name} brightness command failed.`,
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
      const previous = { on: light.on, pct: light.pct };
      light.on = !light.on;
      if (!light.on) light.pct = 0;
      lightEditedAt[light.entity] = Date.now();
      const on = light.on;
      runOptimisticCommand({
        keys: [light.entity],
        execute: () =>
          executeCommand({
            domain: "light",
            service: on ? "turn_on" : "turn_off",
            data: { entity_id: light.entity },
            label: `${on ? "Turn on" : "Turn off"} ${light.name}`,
          }),
        rollback: () => {
          light.on = previous.on;
          light.pct = previous.pct;
        },
        cancellationMessage: `${light.name} command cancelled.`,
        failureMessage: `${light.name} command failed.`,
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
            </div>
          </div>

          {/* sheet */}
          <div class="sheet">
            {/* presence detection info bar */}
            {room.value.presenceSensor && (
              <PresenceBanner
                detected={presenceDetected.value}
                sensorName={presenceSensorName.value}
              />
            )}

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

            {/* media — only rooms with a media_player in rooms.yaml */}
            {room.value.mediaPlayer && (
              <RoomMediaCard
                title={media.value.title}
                source={media.value.source || room.value.name}
                art={media.value.art}
                playing={media.value.playing}
                onToggle={toggleRoomMedia}
              />
            )}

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
                  <div key={light.entity}>
                    <div class="devrow">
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
                          <div style="display: flex; align-items: center; gap: 8px;">
                            {light.supportsColor && light.on && (
                              <button
                                type="button"
                                class="color-badge"
                                style={{
                                  background: light.hsColor
                                    ? `hsl(${light.hsColor[0]}, ${light.hsColor[1]}%, 60%)`
                                    : "var(--accent)",
                                }}
                                onClick={() => toggleColorPicker(light.entity)}
                              >
                                <Icon name="palette" />
                              </button>
                            )}
                            <span class={["vl", { dim: !light.on }]}>
                              {light.on ? `${light.pct}%` : "Off"}
                            </span>
                          </div>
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

                    {/* Color picker drawer */}
                    {activeColorPicker.value === light.entity && light.on && (
                      <div class="color-picker-drawer">
                        <div
                          class="color-wheel"
                          onPointerdown={(e) => onColorWheelPointer(light, e)}
                        >
                          <div class="color-wheel-overlay"></div>
                          <div
                            class="color-wheel-handle"
                            style={getColorWheelHandleStyle(light)}
                          ></div>
                        </div>
                        <div class="color-presets">
                          {colorPresets.map((preset) => (
                            <button
                              key={preset.name}
                              type="button"
                              class="color-preset"
                              style={{
                                background: `hsl(${preset.hs[0]}, ${preset.hs[1]}%, 60%)`,
                              }}
                              onClick={() => setPresetColor(light, preset.hs)}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* climate */}
            <div
              class="climate-card"
              style="align-items: center; justify-content: center; gap: 8px; padding: 20px;"
            >
              <div class="label" style="align-self: flex-start;">
                <Icon name="mode_heat" fill />
                HEATING · {room.value.name}
              </div>

              <div class="thermo-dial large" onPointerdown={onThermostatPointer}>
                <svg viewBox="0 0 100 100">
                  <defs>
                    <linearGradient
                      id="thermostat-gradient-large"
                      x1="0%"
                      y1="100%"
                      x2="100%"
                      y2="0%"
                    >
                      <stop offset="0%" stop-color="oklch(0.7 0.09 230)" />
                      <stop offset="60%" stop-color="oklch(0.82 0.1 90)" />
                      <stop offset="100%" stop-color="oklch(0.65 0.15 40)" />
                    </linearGradient>
                  </defs>
                  <path
                    class="dial-track-bg"
                    d="M 21.72 78.28 A 40 40 0 1 1 78.28 78.28"
                    fill="none"
                    stroke-width="5.5"
                    stroke-linecap="round"
                  />
                  <path
                    class="dial-track-active"
                    d="M 21.72 78.28 A 40 40 0 1 1 78.28 78.28"
                    fill="none"
                    stroke-width="5.5"
                    stroke-linecap="round"
                    style={{
                      strokeDashoffset: 188.5 * (1 - thermostatDialPct.value),
                      stroke: "url(#thermostat-gradient-large)",
                    }}
                  />
                  <circle
                    class="dial-handle"
                    cx={thermostatDialHandleCoords.value.cx}
                    cy={thermostatDialHandleCoords.value.cy}
                    r="4.5"
                  />
                </svg>
                <div class="dial-face">
                  <span class="target-val">{store.setTemp}°</span>
                  <span class="status-lbl">Heating</span>
                </div>
              </div>

              <div class="subtle" style="font-size: 12.5px; color: var(--muted2); margin-top: 4px;">
                Indoor temperature is{" "}
                {roomTemp.value != null
                  ? `${Math.round(roomTemp.value)}°`
                  : `${store.currentTemp}°`}
              </div>
            </div>
          </div>
        </div>

        {/* bottom action bar */}
        <div class="actionbar">
          <button type="button" class="act ghost" onClick={allOff}>
            <Icon name="power_settings_new" />
            All off
          </button>
        </div>
      </section>
    );
  },
});
