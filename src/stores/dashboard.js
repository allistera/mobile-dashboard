import { defineStore } from "pinia";
import { fetchState, readValue } from "../services/homeAssistant.js";

/* Live HA mapping for the climate hero's big number.
   Spec: home-assistant/home.yaml → climate_current_temp. */
const CURRENT_TEMP_ENTITY = "sensor.average_temperature_helper";
const CURRENT_TEMP_PATH = "state";

/* Central interactive state for the dashboard. Static layout/content lives in
   the views and src/data; anything the user can toggle or step lives here so
   it survives navigation between screens. */
export const useDashboardStore = defineStore("dashboard", {
  state: () => ({
    currentTemp: 21, // big number on the home climate hero (read-only here)
    setTemp: 23, // target temperature, adjusted by the stepper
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
    nudgeTemp(delta) {
      this.setTemp = Math.min(30, Math.max(10, this.setTemp + delta));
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
