import { computed, defineComponent, onBeforeUnmount, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { isClimateTargetWired, useDashboardStore } from "../stores/dashboard.js";
import { findRoom } from "../data/rooms.js";
import { useEscape } from "../composables/useEscape.js";
import { useRoomStates } from "../composables/useRoomStates.js";
import { usePointerDrag } from "../composables/usePointerDrag.js";
import { useRoomAmbience } from "../composables/useRoomAmbience.js";
import { useRoomLights } from "../composables/useRoomLights.js";
import {
  ACTIVE_STATES,
  executeCommand,
  resolveImageUrl,
  stateOf,
} from "../services/homeAssistant.js";
import { createEditGuard } from "../services/editGuard.js";
import { hvacLabel } from "../services/hvacLabel.js";
import { createOptimisticCommandRunner } from "../services/uiCommandReliability.js";
import Icon from "../components/Icon.jsx";
import PresenceBanner from "../components/PresenceBanner.jsx";
import RoomMediaCard from "../components/RoomMediaCard.jsx";
import RoomLightsGroup from "../components/RoomLightsGroup.jsx";
import ThermostatDial from "../components/ThermostatDial.jsx";

const warmths = ["Warm", "Neutral", "Cool"]; // kelvin per option: room-detail.yaml

/* Dial geometry: the conic gradient's coloured arc starts at 218° (from the
   top, clockwise) and sweeps 252°, so 0% brightness = 218° and 100% = 110°. */
const DIAL_START_DEG = 218;
const DIAL_SWEEP_DEG = 252;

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

export default defineComponent({
  name: "RoomDetailView",
  setup() {
    const route = useRoute();
    const router = useRouter();
    const store = useDashboardStore();
    const runOptimisticCommand = createOptimisticCommandRunner((message) => {
      store.lastCommandError = message;
    });

    // An unknown /rooms/:id (stale bookmark, mistyped link) has no room to
    // drive: send it back to the grid and render nothing meanwhile, so no
    // poll or control can touch another room's devices.
    // Read the id once: useRoute() follows the *global* route, so after
    // navigating away it would point elsewhere while this instance's
    // in-flight polls and command rollbacks are still settling. The keyed
    // <RouterView> remounts the view for each room anyway.
    const roomId = route.params.id;
    if (!findRoom(roomId)) {
      router.replace("/rooms");
      return () => null;
    }

    const room = computed(() => findRoom(roomId));
    // Readings just after a local edit are ignored, then taken again. Keys:
    // "dial", "media", "warmth", "mood" and each secondary light's entity id.
    const edits = createEditGuard();
    onBeforeUnmount(() => edits.dispose());
    // Warmth + Moods: primary light colour temperature and the Hue scene select
    const { warmth, warmthSupported, setWarmth, mood, moodAvailable, setMood, refreshAmbience } =
      useRoomAmbience({ room, runOptimisticCommand, edits });

    const close = () => router.push("/rooms");
    useEscape(close);
    // dial, light bars and colour wheels: one drag at a time, reverted if
    // the browser cancels it or the view unmounts mid-drag
    const startDrag = usePointerDrag();

    /* --- dial: primary-light brightness + room temperature ------------- */
    const dialEl = ref(null);
    /** @type {import("vue").Ref<number | null>} null until the light reports in */
    const dialPct = ref(null);
    const roomTemp = ref(null); // °C from temp_sensor; null → show brightness
    const dragging = ref(false);
    let dialPreviewPct = null;

    // Pull the primary light's brightness and the room temperature; the drag
    // guard keeps a poll from snapping the dial back mid-adjustment.
    const refreshDial = async (map) => {
      const { primaryLight, tempSensor } = room.value;
      if (tempSensor && (!map || map[tempSensor])) {
        try {
          const state = await stateOf(tempSensor, map);
          const value = Number(state.state);
          if (Number.isFinite(value)) roomTemp.value = value;
        } catch {
          // not connected / offline — keep current value
        }
      }
      if (primaryLight && (!map || map[primaryLight])) {
        try {
          const state = await stateOf(primaryLight, map);
          if (dragging.value) edits.touch("dial"); // however long it is held
          if (edits.blocks("dial", refreshDial)) return;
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
      const started = startDrag(event, {
        move: (e) => {
          edits.touch("dial");
          dialPct.value = pctFromPointer(e);
        },
        end: commitDial,
        cancel: () => {
          dragging.value = false;
          dialPct.value = dialPreviewPct;
          edits.clear("dial");
        },
      });
      if (!started) return;
      dialPreviewPct = dialPct.value;
      dragging.value = true;
      edits.touch("dial");
      dialPct.value = pctFromPointer(event);
    };
    const commitDial = () => {
      dragging.value = false;
      edits.touch("dial");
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

    const onDialKey = (event) => {
      if (!room.value.primaryLight) return;
      const base = dialPct.value ?? 0;
      const targets = {
        ArrowUp: base + 5,
        ArrowRight: base + 5,
        ArrowDown: base - 5,
        ArrowLeft: base - 5,
        Home: 0,
        End: 100,
      };
      if (!(event.key in targets)) return;
      event.preventDefault();
      dialPreviewPct = dialPct.value;
      dialPct.value = Math.min(100, Math.max(0, targets[event.key]));
      commitDial();
    };

    // Centre readout: the room temperature by default; brightness while
    // dragging (live feedback) or when the room has no temperature sensor.
    const showTemp = computed(() => !dragging.value && roomTemp.value != null);
    const handleAngle = computed(() => DIAL_START_DEG + (dialPct.value / 100) * DIAL_SWEEP_DEG);
    const dialReadout = computed(() => {
      if (showTemp.value) return `${Math.round(roomTemp.value)}°`;
      if (dialPct.value === null) return "—";
      return dialPct.value === 0 && !dragging.value ? "Off" : `${dialPct.value}%`;
    });
    // nothing to show in a room with neither a light nor a sensor wired
    const hasDial = Boolean(room.value.primaryLight || room.value.tempSensor);
    const hvac = computed(() => hvacLabel(store.climateAction));

    /* --- lights group: the room's secondary_lights (see useRoomLights) --- */
    const lights = useRoomLights({ room, runOptimisticCommand, startDrag, edits });
    const { secLights, refreshSecondary } = lights;

    /* --- media card: the room's media_player (only when defined) -------- */
    const media = ref({
      title: "Nothing playing",
      source: "",
      art: "",
      state: "unknown", // the player's raw state
      details: {}, // full attributes, for the player dialog
    });

    const refreshMedia = async (map) => {
      if (!room.value.mediaPlayer) return;
      try {
        const state = await stateOf(room.value.mediaPlayer, map);
        media.value.source = state.attributes?.friendly_name ?? room.value.mediaPlayer;
        media.value.title = state.attributes?.media_title ?? "Nothing playing";
        media.value.art = resolveImageUrl(state.attributes?.entity_picture);
        media.value.details = state.attributes ?? {};
        if (edits.blocks("media", refreshMedia)) return;
        media.value.state = state.state;
      } catch {
        // not connected / offline — keep current values
      }
    };

    /* Play/pause the room's player, optimistically flipping the icon. */
    const toggleRoomMedia = () => {
      const previous = media.value.state;
      media.value.state = previous === "playing" ? "paused" : "playing";
      edits.touch("media");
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
          media.value.state = previous;
        },
        cancellationMessage: `${room.value.name} media command cancelled.`,
        failureMessage: `${room.value.name} media command failed.`,
      });
    };

    /* Any other media_player service from the player dialog (skip, seek,
       volume, mute); the next poll or push reconciles the dialog. */
    const controlRoomMedia = (service, data = {}) => {
      const { mediaPlayer, name } = room.value;
      runOptimisticCommand({
        keys: [`${mediaPlayer}:${service}`],
        execute: () =>
          executeCommand({
            domain: "media_player",
            service,
            data: { ...data, entity_id: mediaPlayer },
            label: `${name} media: ${service.replaceAll("_", " ")}`,
          }),
        cancellationMessage: `${name} media command cancelled.`,
        failureMessage: `${name} media command failed.`,
      });
    };

    /* --- presence: check room occupancy --------------------------------- */
    const presenceDetected = ref(false);
    const presenceSensorName = ref("Presence");

    const refreshPresence = async (map) => {
      if (!room.value.presenceSensor) return;
      try {
        const state = await stateOf(room.value.presenceSensor, map);
        presenceDetected.value = ACTIVE_STATES.has(state.state);
        presenceSensorName.value = state.attributes?.friendly_name ?? "Presence Detection";
      } catch {
        // not connected / offline
      }
    };

    const { primaryLight, tempSensor, secondaryLights, mediaPlayer, presenceSensor, sceneSelect } =
      room.value;
    useRoomStates(
      [primaryLight, tempSensor, ...secondaryLights, mediaPlayer, presenceSensor, sceneSelect],
      (map) => {
        refreshDial(map);
        refreshSecondary(map);
        refreshMedia(map);
        refreshPresence(map);
        refreshAmbience(map);
      },
      (id, state) => {
        const mini = { [id]: state };
        if (id === primaryLight || id === tempSensor) refreshDial(mini);
        if (secondaryLights.includes(id)) refreshSecondary(mini);
        if (id === mediaPlayer) refreshMedia(mini);
        if (id === presenceSensor) refreshPresence(mini);
        if (id === primaryLight || id === sceneSelect) refreshAmbience(mini);
      },
    );

    /* "All off": turn off the primary + every secondary light in one call. */
    const allOff = () => {
      const targets = [room.value.primaryLight, ...room.value.secondaryLights].filter(Boolean);
      if (!targets.length) return;
      const previousDialPct = dialPct.value;
      const previousLights = new Map(
        secLights.value.map((light) => [light.entity, { on: light.on, pct: light.pct }]),
      );
      if (room.value.primaryLight) dialPct.value = 0;
      edits.touch("dial");
      for (const light of secLights.value) {
        light.on = false;
        light.pct = 0;
        edits.touch(light.entity);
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
          <div class={["sheet", { "no-dial": !hasDial }]}>
            {/* presence detection info bar */}
            {room.value.presenceSensor && (
              <PresenceBanner
                detected={presenceDetected.value}
                sensorName={presenceSensorName.value}
              />
            )}

            {/* dial — drag around the ring to set the primary light; the
                face covers the ring's middle, so touching it changes nothing */}
            {hasDial && (
              <div class="dial" ref={dialEl}>
                {room.value.primaryLight && (
                  <div
                    class="ring"
                    role="slider"
                    tabindex="0"
                    aria-label={`${room.value.name} brightness`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={dialPct.value ?? undefined}
                    aria-valuetext={dialPct.value === null ? "Unknown" : `${dialPct.value}%`}
                    onPointerdown={onDialDown}
                    onKeydown={onDialKey}
                  ></div>
                )}
                {dialPct.value !== null && (
                  <div class="handle-arm" style={`transform:rotate(${handleAngle.value}deg)`}>
                    <div class="handle"></div>
                  </div>
                )}
                <div class="face">
                  <Icon name={showTemp.value ? "device_thermostat" : "wb_incandescent"} fill />
                  <span class="val">{dialReadout.value}</span>
                  <span class="cap">
                    {showTemp.value || !room.value.primaryLight ? "Temperature" : "Brightness"}
                  </span>
                </div>
              </div>
            )}

            {/* warmth segmented */}
            <div class="segmented">
              {warmths.map((option) => (
                <button
                  key={option}
                  type="button"
                  class={["seg", { active: warmth.value === option }]}
                  disabled={!warmthSupported.value}
                  aria-pressed={warmth.value === option ? "true" : "false"}
                  onClick={() => setWarmth(option)}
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
              </div>
              <div class="moods">
                {moods.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    class={["mood", { light: item.light, active: mood.value === item.id }]}
                    style={item.style}
                    disabled={!moodAvailable(item.id)}
                    aria-pressed={mood.value === item.id ? "true" : "false"}
                    onClick={() => setMood(item.id)}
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
                state={media.value.state}
                entityId={room.value.mediaPlayer}
                sources={room.value.mediaSources}
                details={media.value.details}
                onToggle={toggleRoomMedia}
                onControl={controlRoomMedia}
              />
            )}

            {/* lights group — the room's secondary_lights from rooms.yaml */}
            <RoomLightsGroup lights={lights} />

            {isClimateTargetWired() && room.value.id !== "living-room" && (
              <div
                class="climate-card"
                style="align-items: center; justify-content: center; gap: 8px; padding: 20px;"
              >
                {hvac.value && (
                  <div class="label" style="align-self: flex-start;">
                    <Icon name={hvac.value.icon} fill />
                    {hvac.value.text} · {room.value.name}
                  </div>
                )}

                <ThermostatDial large statusLabel={hvac.value?.text} />

                {(roomTemp.value ?? store.currentTemp) !== null && (
                  <div
                    class="subtle"
                    style="font-size: 12.5px; color: var(--muted2); margin-top: 4px;"
                  >
                    Indoor temperature is {Math.round(roomTemp.value ?? store.currentTemp)}°
                  </div>
                )}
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
        </div>
      </section>
    );
  },
});
