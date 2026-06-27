import { defineStore } from "pinia";
import { callService, fetchState, readValue } from "../services/homeAssistant.js";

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
    scene: "home", // home | night | movie | away
    roomFilter: "all", // all | active | favorites
    securityMode: "Away", // Off | Home | Away | Night
    isPlaying: true, // shared media transport (home list + room detail)
    tiles: [
      {
        id: "living",
        name: "Living Room",
        icon: "lightbulb",
        fill: true,
        on: true,
        statOn: "3 lights · On",
        statOff: "3 lights · Off",
      },
      {
        id: "door",
        name: "Front Door",
        icon: "lock",
        fill: true,
        on: true,
        statOn: "Locked · Secure",
        statOff: "Unlocked",
      },
      {
        id: "cameras",
        name: "Cameras",
        icon: "videocam",
        fill: false,
        on: true,
        statOn: "2 online",
        statOff: "Off",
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
        fill: false,
        on: false,
        statOn: "On",
        statOff: "Off",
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
    setScene(scene) {
      this.scene = scene;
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
      if (tile) tile.on = !tile.on;
    },
  },
});
