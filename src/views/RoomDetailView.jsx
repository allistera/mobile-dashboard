import { defineComponent, ref, computed, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { findRoom } from "../data/rooms.js";
import { useEscape } from "../composables/useEscape.js";
import { LIVE_RECONCILE_MS, usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { usePointerDrag } from "../composables/usePointerDrag.js";
import { useRoomAmbience } from "../composables/useRoomAmbience.js";
import { useRoomLights } from "../composables/useRoomLights.js";
import {
  ACTIVE_STATES,
  executeCommand,
  fetchStatesMap,
  resolveImageUrl,
  stateOf,
} from "../services/homeAssistant.js";
import { onStateChange } from "../services/haLive.js";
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
    // Warmth + Moods: primary light colour temperature and the Hue scene select
    const { warmth, warmthSupported, setWarmth, mood, moodAvailable, setMood, refreshAmbience } =
      useRoomAmbience({ room, runOptimisticCommand, guardMs: DIAL_GUARD_MS });

    const close = () => router.push("/rooms");
    useEscape(close);
    // dial, light bars and colour wheels: one drag at a time, reverted if
    // the browser cancels it or the view unmounts mid-drag
    const startDrag = usePointerDrag();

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
          const state = await stateOf(tempSensor, map);
          const value = Number(state.state);
          if (Number.isFinite(value)) roomTemp.value = value;
        } catch {
          // not connected / offline — keep current value
        }
      }
      if (primaryLight) {
        try {
          const state = await stateOf(primaryLight, map);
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

    usePollWhileVisible(
      async () => {
        const map = await fetchStatesMap().catch(() => null);
        refreshDial(map);
        refreshSecondary(map);
        refreshMedia(map);
        refreshPresence(map);
        refreshAmbience(map);
      },
      DIAL_POLL_MS,
      { liveMs: LIVE_RECONCILE_MS },
    ); // the onStateChange below covers live updates

    onMounted(() => {
      // live push: feed each event through the same refreshers as a
      // single-entity map — entities the map lacks just keep their values
      const unsubscribe = onStateChange((entityId, state) => {
        const mini = { [entityId]: state };
        refreshDial(mini);
        refreshSecondary(mini);
        refreshMedia(mini);
        refreshPresence(mini);
        refreshAmbience(mini);
      });
      onUnmounted(() => unsubscribe());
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
      const started = startDrag(event, {
        move: (e) => {
          dialEditedAt = Date.now();
          dialPct.value = pctFromPointer(e);
        },
        end: commitDial,
        cancel: () => {
          dragging.value = false;
          dialPct.value = dialPreviewPct;
          dialEditedAt = 0;
        },
      });
      if (!started) return;
      dialPreviewPct = dialPct.value;
      dragging.value = true;
      dialEditedAt = Date.now();
      dialPct.value = pctFromPointer(event);
    };
    const commitDial = () => {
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

    /* --- lights group: the room's secondary_lights (see useRoomLights) --- */
    const lights = useRoomLights({ room, runOptimisticCommand, startDrag, guardMs: DIAL_GUARD_MS });
    const { secLights, lightEditedAt, refreshSecondary } = lights;

    /* --- media card: the room's media_player (only when defined) -------- */
    const media = ref({
      title: "Nothing playing",
      source: "",
      art: "",
      playing: false,
      details: {}, // full attributes, for the player dialog
    });
    let mediaEditedAt = 0;

    const refreshMedia = async (map) => {
      if (!room.value.mediaPlayer) return;
      try {
        const state = await stateOf(room.value.mediaPlayer, map);
        media.value.source = state.attributes?.friendly_name ?? room.value.mediaPlayer;
        media.value.title = state.attributes?.media_title ?? "Nothing playing";
        media.value.art = resolveImageUrl(state.attributes?.entity_picture);
        media.value.details = state.attributes ?? {};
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
                playing={media.value.playing}
                entityId={room.value.mediaPlayer}
                sources={room.value.mediaSources}
                details={media.value.details}
                onToggle={toggleRoomMedia}
                onControl={controlRoomMedia}
              />
            )}

            {/* lights group — the room's secondary_lights from rooms.yaml */}
            <RoomLightsGroup lights={lights} />

            {room.value.id !== "living-room" && (
              <div
                class="climate-card"
                style="align-items: center; justify-content: center; gap: 8px; padding: 20px;"
              >
                <div class="label" style="align-self: flex-start;">
                  <Icon name="mode_heat" fill />
                  HEATING · {room.value.name}
                </div>

                <ThermostatDial large statusLabel="Heating" />

                <div
                  class="subtle"
                  style="font-size: 12.5px; color: var(--muted2); margin-top: 4px;"
                >
                  Indoor temperature is{" "}
                  {roomTemp.value != null
                    ? `${Math.round(roomTemp.value)}°`
                    : `${store.currentTemp}°`}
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
        </div>
      </section>
    );
  },
});
