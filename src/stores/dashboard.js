import { defineStore } from "pinia";
import { callService, fetchState, readValue, resolveImageUrl } from "../services/homeAssistant.js";
import { homeDisplay, homeElements, homeChips } from "../data/homeSpec.js";

/* Live HA mapping for the climate hero's big number.
   Spec: home-assistant/home.yaml → climate_current_temp. */
const CURRENT_TEMP_ENTITY = "sensor.average_temperature_helper";
const CURRENT_TEMP_PATH = "state";

/* Live HA mapping for the climate hero's target temperature ("Set to 23°").
   Spec: home-assistant/home.yaml → climate_set_temp. The stepper writes back
   via input_number.set_value, so polling must not clobber an edit mid-flight. */
const SET_TEMP_ENTITY = "input_number.heating_target_temperature";
const SET_TEMP_GUARD_MS = 6000; // ignore polled value briefly after a local edit
let setTempEditedAt = 0;

/* Live HA mappings for the climate hero status + "Running now" media row.
   Spec: home-assistant/home.yaml → climate_action, climate_area_name, media_*. */
const CLIMATE_STATUS_ENTITY = "climate.wireless_temperature_sensor_x";
const MEDIA_ENTITY = "media_player.apple_tv";
const MEDIA_GUARD_MS = 6000; // ignore polled play-state briefly after a tap
let mediaEditedAt = 0;

/* Brightness light tiles. When the spec marks a light tile with `brightness:
   true` it renders as a blinds-style fill bar showing the light's brightness %
   (light.brightness is 0-255). The tile carries its own HA entity, so the light
   actions below (toggleLight / previewBrightness / setBrightness /
   fetchLightBrightness) are keyed by tile id and work for any such tile.
   Spec: home-assistant/home.yaml → tile_living_lights, tile_hallway. */
const LIVING_LIGHTS_SPEC = homeElements.tile_living_lights ?? {};
const LIVING_LIGHTS_ENTITY = "light.living_room";
const LIVING_LIGHTS_BRIGHTNESS =
  LIVING_LIGHTS_SPEC.domain === "light" && LIVING_LIGHTS_SPEC.brightness === true;
const HALLWAY_LIGHTS_SPEC = homeElements.tile_hallway ?? {};
const HALLWAY_LIGHTS_ENTITY = "light.hallway_lights";
const HALLWAY_LIGHTS_BRIGHTNESS =
  HALLWAY_LIGHTS_SPEC.domain === "light" && HALLWAY_LIGHTS_SPEC.brightness === true;
const BEDROOM_LIGHT_SPEC = homeElements.tile_bedroom ?? {};
const BEDROOM_LIGHT_ENTITY = "light.bedroom_light";
const BEDROOM_LIGHT_BRIGHTNESS =
  BEDROOM_LIGHT_SPEC.domain === "light" && BEDROOM_LIGHT_SPEC.brightness === true;
const LIGHT_GUARD_MS = 6000; // ignore polled state briefly after a local edit
const lightEditedAt = {}; // tile id → timestamp of the last local edit

/* Fan quick-control tile. Backed by a switch entity, so tapping the tile calls
   switch.turn_on / turn_off and the poll reads its on/off back. Spec:
   home-assistant/home.yaml → tile_fan. */
const FAN_ENTITY = "switch.fan";
const FAN_GUARD_MS = 6000; // ignore polled state briefly after a local toggle
let fanEditedAt = 0;

// Per-chip timers for polling a running script until it finishes.
const scriptTimers = {};
const SCRIPT_POLL_MS = 1000; // how often to re-check a running script
const SCRIPT_START_MS = 800; // grace before the first check (let HA flip to "on")
// Default selected chip = the first scene-type chip (script chips only light up
// while running, so they can't be the default selection).
const DEFAULT_SCENE = homeChips.find((chip) => chip.domain === "scene")?.id ?? null;

/* Central interactive state for the dashboard. Static layout/content lives in
   the views and src/data; anything the user can toggle or step lives here so
   it survives navigation between screens. */
export const useDashboardStore = defineStore("dashboard", {
  state: () => ({
    currentTemp: 21, // big number on the home climate hero (read-only here)
    setTemp: 23, // target temperature, adjusted by the stepper + synced to HA
    setTempMin: 15, // bounds/step mirror the input_number helper's own config
    setTempMax: 25,
    setTempStep: 0.5,
    scene: DEFAULT_SCENE, // selected scene chip id (scene-type chips)
    runningScenes: {}, // chip id → true while its script runs (script chips only)
    roomFilter: "all", // all | active | favorites
    securityMode: "Away", // Off | Home | Away | Night
    // climate hero status (climate.wireless_temperature_sensor_x)
    climateAction: "heat", // hvac_action if reported, else hvac_mode (entity state)
    climateArea: "Living Room", // climate entity friendly_name
    // home "Running now" media row (media_player.apple_tv)
    mediaTitle: "Golden Hour",
    mediaSource: "Kitchen speakers",
    mediaArt: "", // resolved entity_picture URL; "" falls back to the placeholder
    mediaState: "playing", // playing | paused | idle
    isPlaying: true, // room-detail media card transport (local-only)
    // Per-element visibility, sourced directly from home-assistant/home.yaml
    // (element id → boolean). Set `display: false` on an element in that YAML to
    // hide it; a running-now row hides entirely once all its fields are hidden.
    display: { ...homeDisplay },
    tiles: [
      {
        id: "living",
        name: "Living Room",
        icon: "lightbulb",
        fill: true,
        on: true,
        statOn: "On",
        statOff: "Off",
        brightness: LIVING_LIGHTS_BRIGHTNESS, // render as a blinds-style fill bar
        pct: 0, // brightness %, populated by fetchLightBrightness
        domain: "light",
        entity: LIVING_LIGHTS_ENTITY,
      },
      {
        id: "fan",
        name: "Fan",
        icon: "mode_fan",
        fill: true,
        on: false,
        statOn: "On",
        statOff: "Off",
        spin: true, // spin the icon while the tile is on (see renderTile / CSS)
        domain: "switch", // wired to a real HA entity (see toggleTile / fetchFan)
        entity: FAN_ENTITY,
      },
      {
        id: "hallway",
        name: "Hallway",
        icon: "lightbulb",
        fill: true,
        on: true,
        statOn: "On",
        statOff: "Off",
        brightness: HALLWAY_LIGHTS_BRIGHTNESS, // render as a blinds-style fill bar
        pct: 0, // brightness %, populated by fetchLightBrightness
        domain: "light",
        entity: HALLWAY_LIGHTS_ENTITY,
      },
      {
        id: "speakers",
        name: "Speakers",
        icon: "music_note",
        fill: true,
        on: false,
        statOn: "Playing",
        statOff: "Paused",
      },
      {
        id: "bedroom",
        name: "Bedroom",
        icon: "bed",
        fill: true,
        on: false,
        statOn: "On",
        statOff: "Off",
        brightness: BEDROOM_LIGHT_BRIGHTNESS, // render as a blinds-style fill bar
        pct: 0, // brightness %, populated by fetchLightBrightness
        domain: "light",
        entity: BEDROOM_LIGHT_ENTITY,
      },
    ],
  }),
  actions: {
    /* Pull the current temperature from Home Assistant and update the hero
       number. Stays on the existing value if HA is unreachable or unconfigured
       so the screen never shows a broken/empty reading. */
    async fetchCurrentTemp() {
      try {
        const state = await fetchState(CURRENT_TEMP_ENTITY);
        const value = Number(readValue(state, CURRENT_TEMP_PATH));
        if (Number.isFinite(value)) {
          this.currentTemp = Math.round(value);
        }
      } catch {
        // not connected / offline — keep the current value
      }
    },
    /* Pull the target temperature (and the helper's bounds/step) from Home
       Assistant. Skips overwriting setTemp for a moment after a local edit so a
       poll landing mid-write can't visibly revert the value the user just set. */
    async fetchSetTemp() {
      try {
        const state = await fetchState(SET_TEMP_ENTITY);
        const min = Number(state.attributes?.min);
        const max = Number(state.attributes?.max);
        const step = Number(state.attributes?.step);
        if (Number.isFinite(min)) this.setTempMin = min;
        if (Number.isFinite(max)) this.setTempMax = max;
        if (Number.isFinite(step) && step > 0) this.setTempStep = step;

        if (Date.now() - setTempEditedAt < SET_TEMP_GUARD_MS) return;
        const value = Number(readValue(state, "state"));
        if (Number.isFinite(value)) this.setTemp = value;
      } catch {
        // not connected / offline — keep the current value
      }
    },
    /* Step the target temperature by one helper-step in `direction` (+1/-1),
       optimistically, then push it to HA. Bounds + step come from the helper. */
    nudgeTemp(direction) {
      const step = this.setTempStep || 1;
      const next = Math.min(
        this.setTempMax,
        Math.max(this.setTempMin, this.setTemp + direction * step),
      );
      // snap to the step grid and trim float drift (e.g. 21 + 0.5 → "21.5")
      this.setTemp = Number((Math.round(next / step) * step).toFixed(2));
      setTempEditedAt = Date.now();
      callService("input_number", "set_value", {
        entity_id: SET_TEMP_ENTITY,
        value: this.setTemp,
      }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    },
    /* Pull the climate hero status (the "HEATING" label + zone name) from HA.
       Prefers hvac_action; falls back to the hvac mode for thermostats (like
       this one) that don't report an action attribute. */
    async fetchClimateStatus() {
      try {
        const state = await fetchState(CLIMATE_STATUS_ENTITY);
        const action = state.attributes?.hvac_action ?? state.state;
        if (action) this.climateAction = String(action);
        const area = readValue(state, "attributes.friendly_name");
        if (area) this.climateArea = String(area);
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Pull the "Running now" media row (title, source, play state) from HA.
       Guards the play state briefly after a tap so a poll can't flip the icon
       back while media_play_pause is still propagating. */
    async fetchMedia() {
      try {
        const state = await fetchState(MEDIA_ENTITY);
        const title = readValue(state, "attributes.media_title");
        const source = readValue(state, "attributes.friendly_name");
        if (title != null) this.mediaTitle = String(title);
        if (source != null) this.mediaSource = String(source);
        this.mediaArt = resolveImageUrl(readValue(state, "attributes.entity_picture"));
        if (Date.now() - mediaEditedAt < MEDIA_GUARD_MS) return;
        if (state.state) this.mediaState = state.state;
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Pull a light tile's on/off + brightness. The fill bar shows the brightness
       % while the light is on; when off the tile shows the on/off toggle instead.
       No-op unless the tile is a brightness tile wired to an entity. Skips the
       update briefly after a local edit so a poll can't revert it mid-write. */
    async fetchLightBrightness(id) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile || !tile.brightness || !tile.entity) return;
      try {
        const state = await fetchState(tile.entity);
        if (Date.now() - (lightEditedAt[id] ?? 0) < LIGHT_GUARD_MS) return;
        tile.on = state.state === "on";
        const brightness = Number(state.attributes?.brightness);
        tile.pct =
          tile.on && Number.isFinite(brightness) ? Math.round((brightness / 255) * 100) : 0;
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Pull the fan's on/off for its quick-control tile. Skips the update briefly
       after a local toggle so a poll can't revert it mid-write. */
    async fetchFan() {
      const tile = this.tiles.find((t) => t.id === "fan");
      if (!tile) return;
      try {
        const state = await fetchState(FAN_ENTITY);
        if (Date.now() - fanEditedAt < FAN_GUARD_MS) return;
        tile.on = state.state === "on";
      } catch {
        // not connected / offline — keep current value
      }
    },
    /* Turn a light tile on/off, optimistically, then tell HA. Turning on with no
       brightness lets HA restore the light's previous level. */
    toggleLight(id) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile || !tile.entity) return;
      tile.on = !tile.on;
      if (!tile.on) tile.pct = 0; // off → empty the bar immediately
      lightEditedAt[id] = Date.now();
      callService("light", tile.on ? "turn_on" : "turn_off", {
        entity_id: tile.entity,
      }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    },
    /* Move the brightness bar while dragging — visual only, no HA write yet. */
    previewBrightness(id, pct) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile) return;
      tile.pct = Math.min(100, Math.max(0, Math.round(pct)));
      tile.on = true;
      lightEditedAt[id] = Date.now();
    },
    /* Commit a brightness level to HA (light.turn_on with brightness_pct; 0
       turns it off). Called on release / keyboard adjust. */
    setBrightness(id, pct) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile || !tile.entity) return;
      const value = Math.min(100, Math.max(0, Math.round(pct)));
      tile.pct = value;
      tile.on = value > 0;
      lightEditedAt[id] = Date.now();
      const service = value > 0 ? "turn_on" : "turn_off";
      const data =
        value > 0
          ? { entity_id: tile.entity, brightness_pct: value }
          : { entity_id: tile.entity };
      callService("light", service, data).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    },
    /* Play/pause the real media player, optimistically flipping the icon. */
    toggleMediaPlayer() {
      this.mediaState = this.mediaState === "playing" ? "paused" : "playing";
      mediaEditedAt = Date.now();
      callService("media_player", "media_play_pause", {
        entity_id: MEDIA_ENTITY,
      }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    },
    /* Tap a scene chip. A `scene` chip runs scene.turn_on and becomes the
       selected (highlighted) scene; a `script` chip runs script.turn_on and
       stays highlighted while the script is running (watchScript clears it when
       the script entity returns to "off"). Tapping a script chip that's already
       running stops it (script.turn_off) instead of starting another run. With
       no entity configured it just selects locally (design fallback). */
    activateScene(id) {
      const action = homeChips.find((chip) => chip.id === id) ?? {};
      if (action.domain === "script" && action.entity) {
        if (this.runningScenes[id]) {
          // already running → stop it
          this.runningScenes[id] = false;
          clearTimeout(scriptTimers[id]);
          callService("script", "turn_off", { entity_id: action.entity }).catch(() => {
            this.runningScenes[id] = true; // stop failed — it's still running
          });
          return;
        }
        this.runningScenes[id] = true; // optimistic until the poll confirms
        callService("script", "turn_on", { entity_id: action.entity }).catch(() => {
          this.runningScenes[id] = false;
        });
        this.watchScript(id, action.entity);
        return;
      }
      this.scene = id; // scene chip (or unconfigured) → selected highlight
      if (action.entity) {
        callService("scene", "turn_on", { entity_id: action.entity }).catch(() => {
          // write failed (offline / rejected) — selection highlight still holds
        });
      }
    },
    /* Poll a script entity until it stops running, keeping its chip active. */
    watchScript(id, entity) {
      clearTimeout(scriptTimers[id]);
      const check = async () => {
        try {
          const state = await fetchState(entity);
          const running = state.state === "on";
          this.runningScenes[id] = running;
          if (running) scriptTimers[id] = setTimeout(check, SCRIPT_POLL_MS);
        } catch {
          this.runningScenes[id] = false; // can't reach HA — stop showing active
        }
      };
      scriptTimers[id] = setTimeout(check, SCRIPT_START_MS);
    },
    /* Refresh which script chips are currently running (catches scripts started
       elsewhere); scene chips have no running state. */
    async fetchSceneStates() {
      for (const chip of homeChips) {
        if (chip.domain !== "script" || !chip.entity) continue;
        try {
          const state = await fetchState(chip.entity);
          this.runningScenes[chip.id] = state.state === "on";
        } catch {
          // not connected / offline — keep current value
        }
      }
    },
    setRoomFilter(filter) {
      this.roomFilter = filter;
    },
    setSecurityMode(mode) {
      this.securityMode = mode;
    },
    toggleMedia() {
      this.isPlaying = !this.isPlaying;
    },
    toggleTile(id) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile) return;
      tile.on = !tile.on;
      // Tiles wired to a real entity (currently the fan switch) write through to
      // HA; cosmetic tiles (speakers) just flip locally.
      if (tile.domain === "switch" && tile.entity) {
        fanEditedAt = Date.now();
        callService("switch", tile.on ? "turn_on" : "turn_off", {
          entity_id: tile.entity,
        }).catch(() => {
          // write failed (offline / rejected) — the next poll reconciles
        });
      }
    },
  },
});
