import { defineStore } from "pinia";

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
