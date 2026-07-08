import { defineStore } from "pinia";
import {
  ACTIVE_STATES,
  callService,
  fetchHistory,
  fetchState,
  fetchStatesMap,
  readValue,
  resolveImageUrl,
} from "../services/homeAssistant.js";
import { onLiveConnect, onStateChange } from "../services/haLive.js";
import { ensureNotifyPermission, securityAlert } from "../services/alerts.js";
import { getPrefs, shouldNotifyAlarm, shouldNotifyZone } from "../services/notificationPrefs.js";

import { homeDisplay, homeTiles, homeChips } from "../data/homeSpec.js";
import { securityCameras, securityZones } from "../data/securitySpec.js";

/* Fetch actions accept an optional pre-fetched states map (fetchStatesMap):
   with it, a screen's whole refresh costs one /api/states call instead of a
   dozen per-entity GETs. Without it they fall back to fetchState. A map that
   lacks the entity rejects, so callers' catch-and-keep behaviour is shared. */
function stateOf(entityId, map) {
  if (map) {
    const state = map[entityId];
    return state ? Promise.resolve(state) : Promise.reject(new Error(`${entityId} missing`));
  }
  return fetchState(entityId);
}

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

/* Live HA mapping for the Security page's armed hero + mode segmented control.
   Spec: home-assistant/security.yaml → alarm_state / alarm_mode_segment.
   Alarmo reports code_arm_required: false and no code_format, so the segments
   arm/disarm directly without a code prompt. */
const ALARM_ENTITY = "alarm_control_panel.alarmo";
const ALARM_GUARD_MS = 6000; // ignore polled state briefly after a local edit
let alarmEditedAt = 0;
// HA alarm state → segment label. Transitional states (arming/pending) aren't
// listed — they resolve through Alarmo's arm_mode attribute instead, so the
// target segment stays highlighted through the exit delay.
const ALARM_STATE_TO_MODE = {
  disarmed: "Off",
  armed_home: "Home",
  armed_away: "Away",
  armed_night: "Night",
};
const ALARM_MODE_TO_SERVICE = {
  Off: "alarm_disarm",
  Home: "alarm_arm_home",
  Away: "alarm_arm_away",
  Night: "alarm_arm_night",
};

/* Zone cards are data-driven from the `zones:` list in security.yaml (see
   securityZones / src/data/securitySpec.js). A zone whose sensor reports an
   active state (ACTIVE_STATES) gets the alert icon + warn pill; anything else
   reads as secure. */

/* Recent-activity timeline: state changes over the last day for the alarm
   panel + every zone sensor (derived from the YAML, so new zones show up
   automatically), newest first, capped for the timeline. */
const ACTIVITY_WINDOW_MS = 24 * 3600 * 1000;
const ACTIVITY_LIMIT = 6;
let activityBusy = false; // skip a poll if the previous history fetch is slow

/* Quick-control tiles are fully data-driven from the YAML (see homeTiles /
   home-assistant/home.yaml). Each tile is either a `light` (toggle + optional
   brightness fill bar) or a `switch` (on/off, e.g. a fan). The tile actions
   below (toggleTile / previewBrightness / setBrightness / fetchTile) are keyed
   by tile id and dispatch on `domain`, so a new tile needs no code — just YAML. */
const TILE_GUARD_MS = 6000; // ignore polled state briefly after a local edit
const tileEditedAt = {}; // tile id → timestamp of the last local edit

// Default selected chip = the first scene-type chip (script chips only light up
// while running, so they can't be the default selection).
const DEFAULT_SCENE = homeChips.find((chip) => chip.domain === "scene")?.id ?? null;

let liveWired = false; // connectLive() runs once per app load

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
    roomFilter: "all", // all | upstairs | downstairs (floor filter on the Rooms grid)
    securityMode: "Away", // Off | Home | Away | Night (mirrors alarm_control_panel.alarmo)
    securityState: "armed_away", // raw alarm state (disarmed|armed_*|arming|pending|triggered)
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
    // Quick-control tiles, built from the YAML spec (homeTiles). Each gets the
    // runtime fields the UI toggles: `on` and (for brightness lights) `pct`.
    tiles: homeTiles.map((tile) => ({ ...tile, on: false, pct: 0 })),
    // Security zone cards, built from the YAML spec (securityZones). Each gets
    // the runtime fields the poll updates: `open` and its `status` label.
    zones: securityZones.map((zone) => ({ ...zone, open: false, status: zone.statOff })),
    // Security camera tiles (securityCameras). Wired tiles get a live flag and
    // a resolved still-image URL; unwired ones keep the placeholder gradient.
    cameras: securityCameras.map((camera) => ({ ...camera, live: false, img: "" })),
    // Recent security activity from HA history ({ id, when, title, warn });
    // empty until fetched — the view keeps its design placeholder rows then.
    activity: [],
  }),
  actions: {
    /* Pull the current temperature from Home Assistant and update the hero
       number. Stays on the existing value if HA is unreachable or unconfigured
       so the screen never shows a broken/empty reading. */
    async fetchCurrentTemp(map) {
      try {
        const state = await stateOf(CURRENT_TEMP_ENTITY, map);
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
    async fetchSetTemp(map) {
      try {
        const state = await stateOf(SET_TEMP_ENTITY, map);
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
    /* Step the target temperature by one helper-step in `direction` (+1/-1). */
    nudgeTemp(direction) {
      this.setClimateTemp(this.setTemp + direction * (this.setTempStep || 0.5));
    },
    /* Set the target temperature (from the stepper or the radial dial drag),
       optimistically, then push it to HA. Bounds + step come from the helper:
       snap to the step grid and trim float drift (e.g. 21 + 0.5 → "21.5"),
       then re-clamp — a max that's off the step grid must win over the snap. */
    setClimateTemp(targetValue) {
      const step = this.setTempStep || 0.5;
      const next = Math.min(this.setTempMax, Math.max(this.setTempMin, targetValue));
      const snapped = Number((Math.round(next / step) * step).toFixed(2));
      this.setTemp = Math.min(this.setTempMax, Math.max(this.setTempMin, snapped));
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
    async fetchClimateStatus(map) {
      try {
        const state = await stateOf(CLIMATE_STATUS_ENTITY, map);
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
    async fetchMedia(map) {
      try {
        const state = await stateOf(MEDIA_ENTITY, map);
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
    /* Refresh every wired quick-control tile from HA (called on mount + poll). */
    refreshTiles(map) {
      for (const tile of this.tiles) {
        if (tile.entity) this.fetchTile(tile.id, map);
      }
    },
    /* Pull one tile's live state from HA. Light tiles read on/off + brightness
       (the fill bar shows the % while on; off shows the on/off toggle); switch
       tiles read on/off. Skips the update briefly after a local edit so a poll
       can't revert it mid-write. */
    async fetchTile(id, map) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile || !tile.entity) return;
      try {
        const state = await stateOf(tile.entity, map);
        if (Date.now() - (tileEditedAt[id] ?? 0) < TILE_GUARD_MS) return;
        tile.on = state.state === "on";
        if (tile.brightness) {
          const brightness = Number(state.attributes?.brightness);
          tile.pct =
            tile.on && Number.isFinite(brightness) ? Math.round((brightness / 255) * 100) : 0;
        }
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Move the brightness bar while dragging — visual only, no HA write yet. */
    previewBrightness(id, pct) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile) return;
      tile.pct = Math.min(100, Math.max(0, Math.round(pct)));
      tile.on = true;
      tileEditedAt[id] = Date.now();
    },
    /* Commit a brightness level to HA (light.turn_on with brightness_pct; 0
       turns it off). Called on release / keyboard adjust. */
    setBrightness(id, pct) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile || !tile.entity) return;
      const value = Math.min(100, Math.max(0, Math.round(pct)));
      tile.pct = value;
      tile.on = value > 0;
      tileEditedAt[id] = Date.now();
      const service = value > 0 ? "turn_on" : "turn_off";
      const data =
        value > 0 ? { entity_id: tile.entity, brightness_pct: value } : { entity_id: tile.entity };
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
       selected (highlighted) scene; a `script` chip toggles: run it, or stop
       it if it's already running. The chip stays highlighted while the script
       runs — the live push (or the Home screen's 30s poll as fallback) clears
       it when the script entity returns to "off". With no entity configured
       it just selects locally (design fallback). */
    activateScene(id) {
      const action = homeChips.find((chip) => chip.id === id) ?? {};
      if (action.domain === "script" && action.entity) {
        const wasRunning = Boolean(this.runningScenes[id]);
        this.runningScenes[id] = !wasRunning; // optimistic until HA confirms
        callService("script", wasRunning ? "turn_off" : "turn_on", {
          entity_id: action.entity,
        }).catch(() => {
          this.runningScenes[id] = wasRunning; // write failed — put it back
        });
        return;
      }
      this.scene = id; // scene chip (or unconfigured) → selected highlight
      if (action.entity) {
        callService("scene", "turn_on", { entity_id: action.entity }).catch(() => {
          // write failed (offline / rejected) — selection highlight still holds
        });
      }
    },
    /* Refresh which script chips are currently running (catches scripts started
       elsewhere); scene chips have no running state. */
    async fetchSceneStates(map) {
      for (const chip of homeChips) {
        if (chip.domain !== "script" || !chip.entity) continue;
        try {
          const state = await stateOf(chip.entity, map);
          this.runningScenes[chip.id] = state.state === "on";
        } catch {
          // not connected / offline — keep current value
        }
      }
    },
    setRoomFilter(filter) {
      this.roomFilter = filter;
    },
    /* Pull the alarm panel state from HA and map it onto the Off/Home/Away/
       Night segmented control. While arming/pending, Alarmo's arm_mode
       attribute names the target mode, so the tapped segment stays active
       through the exit delay. Skips the update briefly after a tap so a poll
       can't revert an in-flight arm/disarm. */
    async fetchAlarm(map) {
      try {
        const state = await stateOf(ALARM_ENTITY, map);
        if (Date.now() - alarmEditedAt < ALARM_GUARD_MS) return;
        this.securityState = state.state;
        const mode =
          ALARM_STATE_TO_MODE[state.state] ?? ALARM_STATE_TO_MODE[state.attributes?.arm_mode];
        if (mode) this.securityMode = mode;
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Rebuild the recent-activity timeline from HA history: last-day state
       changes for the alarm panel and every zone sensor. Titles come from the
       YAML zone labels + statOn/statOff (e.g. "Front Door open", "Hallway
       Motion detected") rather than HA's entity names; alarm changes read as
       "Home mode armed" / "Alarm disarmed" / "Alarm triggered". Transitional
       arming/pending states and unavailable gaps are skipped. Only the latest
       event per zone (and the alarm) is kept — busy motion sensors log
       hundreds of on/off flips a day and would otherwise drown the timeline. */
    async fetchActivity() {
      const zoneBySensor = {};
      for (const zone of this.zones) {
        for (const sensor of zone.sensors) zoneBySensor[sensor] = zone;
      }
      const entities = [ALARM_ENTITY, ...Object.keys(zoneBySensor)];
      const startMs = Date.now() - ACTIVITY_WINDOW_MS;
      if (activityBusy) return; // previous fetch still in flight — don't stack
      activityBusy = true;
      try {
        const history = await fetchHistory(entities, new Date(startMs).toISOString());
        const items = [];
        for (const series of history) {
          const entityId = series[0]?.entity_id;
          if (!entityId) continue;
          for (const point of series) {
            const when = new Date(point.last_changed ?? point.last_updated);
            // drop the state-at-window-start point and anything unusable
            if (Number.isNaN(when.getTime()) || when.getTime() < startMs) continue;
            const state = point.state;
            if (state === "unavailable" || state === "unknown") continue;
            let title;
            let warn = false;
            let key; // dedupe key: one timeline entry per zone / the alarm
            if (entityId === ALARM_ENTITY) {
              if (state === "arming" || state === "pending") continue;
              const mode = ALARM_STATE_TO_MODE[state];
              if (state === "triggered") {
                title = "Alarm triggered";
                warn = true;
              } else if (mode === "Off") {
                title = "Alarm disarmed";
              } else if (mode) {
                title = `${mode} mode armed`;
              } else {
                continue;
              }
              key = "alarm";
            } else {
              const zone = zoneBySensor[entityId];
              const open = ACTIVE_STATES.has(state);
              title = `${zone.name} ${(open ? zone.statOn : zone.statOff).toLowerCase()}`;
              warn = open;
              key = zone.id;
            }
            items.push({ id: `${entityId}-${point.last_changed}`, key, when, title, warn });
          }
        }
        items.sort((a, b) => b.when - a.when);
        const seen = new Set();
        this.activity = items
          .filter((item) => !seen.has(item.key) && seen.add(item.key))
          .slice(0, ACTIVITY_LIMIT);
      } catch {
        // not connected / offline — keep current values
      } finally {
        activityBusy = false;
      }
    },
    /* Refresh every wired camera tile from HA (called on mount + poll). The
       LIVE badge tracks the camera state (streaming/recording) and the tile
       background uses the entity_picture still — its access token rotates, so
       re-resolving each poll also refreshes the thumbnail. */
    async fetchCameras(map) {
      for (const camera of this.cameras) {
        if (!camera.entity) continue;
        try {
          const state = await stateOf(camera.entity, map);
          camera.live = state.state === "streaming" || state.state === "recording";
          camera.img = resolveImageUrl(readValue(state, "attributes.entity_picture"));
        } catch {
          // not connected / offline — keep current values
        }
      }
    },
    /* Refresh every zone card from HA (called on mount + poll). */
    refreshZones(map) {
      for (const zone of this.zones) {
        if (zone.sensors.length) this.fetchZone(zone.id, map);
      }
    },
    /* Pull one zone's sensor state(s) from HA. A zone can watch several
       entities (e.g. two hallway occupancy sensors) — it reads as open while
       ANY of them reports an "open" state (on | open | unlocked), flipping
       the card to the alert icon + warn pill with the zone's statOn label.
       Sensors that are unreachable/unavailable/unknown are ignored; if none
       report a usable state the card keeps its last value rather than
       flashing a bogus "Open". */
    async fetchZone(id, map) {
      const zone = this.zones.find((z) => z.id === id);
      if (!zone || !zone.sensors.length) return;
      const results = await Promise.allSettled(zone.sensors.map((sensor) => stateOf(sensor, map)));
      const states = results
        .filter((result) => result.status === "fulfilled")
        .map((result) => result.value.state)
        .filter((state) => state !== "unavailable" && state !== "unknown");
      if (!states.length) return; // offline / all unavailable — keep current values
      zone.open = states.some((state) => ACTIVE_STATES.has(state));
      zone.status = zone.open ? zone.statOn : zone.statOff;
    },
    /* Tap a segment: optimistically select it, then arm/disarm Alarmo through
       the matching alarm_control_panel service (no code — Alarmo is configured
       with code_arm_required: false). */
    setSecurityMode(mode) {
      const service = ALARM_MODE_TO_SERVICE[mode];
      this.securityMode = mode;
      if (!service) return;
      // arming is a user gesture — the moment browsers allow asking for the
      // notification permission that security alerts need
      if (mode !== "Off") ensureNotifyPermission();
      this.securityState = mode === "Off" ? "disarmed" : "arming";
      alarmEditedAt = Date.now();
      callService("alarm_control_panel", service, { entity_id: ALARM_ENTITY }).catch(() => {
        // write failed (offline / rejected) — the next poll reconciles
      });
    },
    toggleMedia() {
      this.isPlaying = !this.isPlaying;
    },
    /* Toggle a quick-control tile on/off, optimistically, then tell HA. Writes
       through the tile's own domain (light.turn_on/off or switch.turn_on/off);
       turning a light on with no brightness lets HA restore its previous level.
       A tile with no entity just flips locally (design fallback). */
    toggleTile(id) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile) return;
      tile.on = !tile.on;
      if (!tile.on && tile.brightness) tile.pct = 0; // off → empty the bar
      if (!tile.entity || (tile.domain !== "light" && tile.domain !== "switch")) return;
      tileEditedAt[id] = Date.now();
      callService(tile.domain, tile.on ? "turn_on" : "turn_off", {
        entity_id: tile.entity,
      })
        .then(() => {
          // turning a brightness light on restores its previous level in HA —
          // read it back right away so the fill bar doesn't sit at 0% until
          // the guard window lets the next poll through
          if (tile.on && tile.brightness) {
            return fetchState(tile.entity).then((state) => {
              const brightness = Number(state.attributes?.brightness);
              if (state.state === "on" && Number.isFinite(brightness)) {
                tile.pct = Math.round((brightness / 255) * 100);
              }
            });
          }
        })
        .catch(() => {
          // write failed (offline / rejected) — the next poll reconciles
        });
    },
    /* Start the live push connection (App.jsx calls this once on mount).
       Pushed state_changed events land in the same fetch actions the polls
       use; each (re)connect does a full refresh to catch changes that
       happened while the socket was down. The views' 30s polls stay as the
       initial load + offline fallback. */
    connectLive() {
      if (liveWired) return;
      liveWired = true;
      onStateChange((entityId, state) => this.applyStateChange(entityId, state));
      onLiveConnect(async () => {
        const map = await fetchStatesMap().catch(() => null);
        if (!map) return;
        this.fetchCurrentTemp(map);
        this.fetchSetTemp(map);
        this.fetchClimateStatus(map);
        this.fetchMedia(map);
        this.refreshTiles(map);
        this.fetchSceneStates(map);
        this.fetchAlarm(map);
        this.refreshZones(map);
        this.fetchCameras(map);
        this.fetchActivity();
      });
    },
    /* Route one pushed state change to whatever it feeds. A single-entity map
       reuses the fetch actions unchanged — entities the action also reads but
       that aren't in the map just keep their current values (stateOf rejects,
       the action catches). Zones re-read over REST instead: a zone can watch
       several sensors and needs all of them to decide open/closed. */
    applyStateChange(entityId, state) {
      const mini = { [entityId]: state };
      switch (entityId) {
        case CURRENT_TEMP_ENTITY:
          return this.fetchCurrentTemp(mini);
        case SET_TEMP_ENTITY:
          return this.fetchSetTemp(mini);
        case CLIMATE_STATUS_ENTITY:
          return this.fetchClimateStatus(mini);
        case MEDIA_ENTITY:
          return this.fetchMedia(mini);
        case ALARM_ENTITY:
          if (
            state.state === "triggered" &&
            this.securityState !== "triggered" &&
            shouldNotifyAlarm(getPrefs())
          ) {
            securityAlert("Alarm triggered", "The security system has been triggered.");
          }
          this.fetchAlarm(mini);
          this.fetchActivity(); // arm/disarm/trigger shows up in the timeline
          return;
      }
      const tile = this.tiles.find((t) => t.entity === entityId);
      if (tile) return this.fetchTile(tile.id, mini);
      const chip = homeChips.find((c) => c.domain === "script" && c.entity === entityId);
      if (chip) {
        this.runningScenes[chip.id] = state.state === "on";
        return;
      }
      const zone = this.zones.find((z) => z.sensors.includes(entityId));
      if (zone) {
        // a zone opening is worth an immediate heads-up when the user's
        // criteria say so (per-zone: off / only while armed / always —
        // set on the Notifications settings screen)
        const armed =
          this.securityState.startsWith("armed") ||
          this.securityState === "pending" ||
          this.securityState === "triggered";
        if (
          !zone.open &&
          ACTIVE_STATES.has(state.state) &&
          shouldNotifyZone(getPrefs(), zone.id, armed)
        ) {
          securityAlert(
            `${zone.name} ${zone.statOn.toLowerCase()}`,
            armed ? "The security system is armed." : "Zone activity.",
          );
        }
        this.fetchZone(zone.id);
        this.fetchActivity(); // opened/closed shows up in the timeline
        return;
      }
      if (this.cameras.some((camera) => camera.entity === entityId)) {
        this.fetchCameras(mini);
      }
    },
  },
});
