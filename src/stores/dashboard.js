import { defineStore } from "pinia";
import {
  executeCommand,
  fetchHistory,
  fetchState,
  fetchStatesMap,
  readValue,
  resolveImageUrl,
  stateOf,
} from "../services/homeAssistant.js";
import { onLiveConnect, onStateChange } from "../services/haLive.js";
import { createOptimisticCommandRunner } from "../services/uiCommandReliability.js";
import { createEditGuard } from "../services/editGuard.js";
import { ensureNotifyPermission, securityAlert } from "../services/alerts.js";
import { getPrefs, shouldNotifyAlarm, shouldNotifyZone } from "../services/notificationPrefs.js";

import { homeDisplay, homeRuntime, homeTiles, homeChips, homeStats } from "../data/homeSpec.js";
import { unraidEntities, unraidStats } from "../data/unraidSpec.js";
import { securityAlarm, securityCameras, securityZones } from "../data/securitySpec.js";

/* Resolve several independent YAML mappings without assuming they share an
   entity. A tiny per-call promise cache keeps the common same-entity case to
   one request while allowing each mapping to move independently in YAML.
   A value is `undefined` when its entity couldn't be read (not in the map /
   offline) and `null` when the entity was read but the value is absent — so
   callers can tell "keep the last value" from "the attribute went away". */
async function runtimeValues(specs, map) {
  const states = new Map();
  const values = await Promise.all(
    Object.entries(specs).map(async ([key, spec]) => {
      if (!spec?.entity) return [key, undefined];
      if (!states.has(spec.entity)) states.set(spec.entity, stateOf(spec.entity, map));
      try {
        const state = await states.get(spec.entity);
        const value = readValue(state, spec.value);
        const resolved =
          value ?? (spec.fallbackValue ? readValue(state, spec.fallbackValue) : value);
        return [key, resolved ?? null];
      } catch {
        return [key, undefined];
      }
    }),
  );
  return Object.fromEntries(values);
}

/* Live HA mapping for the climate hero's big number.
   Spec: home-assistant/home.yaml → climate_current_temp. */
const CURRENT_TEMP_ENTITY = homeRuntime.currentTemperature.entity;
const CURRENT_TEMP_PATH = homeRuntime.currentTemperature.value;

/* Optimistic writes share one versioned runner per store instance (see
   uiCommandReliability.js): each write is keyed by the control it changes, a
   failure can't undo something the user has since changed, and several
   failures in a row return to the last value HA accepted. A cancelled
   confirmation (YAML command_policy) rolls back silently. The alarm keeps its
   own flow because it also tracks a pending mode and re-syncs from HA. */
const commandRunners = new WeakMap();
function runStoreCommand(store, key, { execute, rollback, failureMessage }) {
  let run = commandRunners.get(store);
  if (!run) {
    run = createOptimisticCommandRunner((message) => {
      store.lastCommandError = message;
    });
    commandRunners.set(store, run);
  }
  return run({ keys: [key], execute, rollback, failureMessage, cancellationMessage: "" });
}

/* After a local edit, readings of that control are ignored for a moment so a
   poll can't revert it mid-write, then it is read again (see editGuard.js).
   Keys: "climate", "media", "alarm" and `tile:<id>`. */
const editGuards = new WeakMap();
function editsOf(store) {
  let edits = editGuards.get(store);
  if (!edits) {
    edits = createEditGuard();
    editGuards.set(store, edits);
  }
  return edits;
}

/* Per-store mutable runtime bookkeeping so separate Pinia instances (tests,
   HMR) never share timers, caches, preview snapshots, or sequence counters. */
const storeRuntimes = new WeakMap();
function runtimeOf(store) {
  let runtime = storeRuntimes.get(store);
  if (!runtime) {
    runtime = {
      setTempPreview: null, // target before the current dial drag (null when idle)
      alarmCommandId: 0, // latest optimistic arm/disarm
      alarmInFlight: 0, // alarm commands sent and not yet settled
      zoneSensorStates: new Map(), // sensor entity_id → last-known state object
      activityBusy: false, // skip a poll if the previous history fetch is slow
      activityPushTimer: null,
      levelPreviews: {}, // tile id → state before the current drag
      tileLevelSeq: new Map(), // tile id → latest level/toggle write sequence
      statsHistoryBusy: new Set(), // groups with a fetch in flight, so slow ones skip a poll
      liveWired: false, // connectLive() runs once per store instance
      entityIndex: null, // entity_id → consumer buckets for O(1) push dispatch
    };
    storeRuntimes.set(store, runtime);
  }
  return runtime;
}

function bumpTileLevelSeq(runtime, id) {
  const next = (runtime.tileLevelSeq.get(id) ?? 0) + 1;
  runtime.tileLevelSeq.set(id, next);
  return next;
}

/* HA history for a set of stats as { entity_id: points }, over the widest
   window any of them asks for. */
async function fetchStatSeries(stats, entityKey = "entity", options) {
  if (!stats.length) return {};
  const entities = [...new Set(stats.map((stat) => stat[entityKey]))];
  const windowMs = Math.max(...stats.map((stat) => stat.hours)) * 3600 * 1000;
  const start = new Date(Date.now() - windowMs).toISOString();
  const history = await fetchHistory(entities, start, options);
  return Object.fromEntries(
    history.filter((series) => series[0]?.entity_id).map((series) => [series[0].entity_id, series]),
  );
}

/* When a binary sensor's history last had it on (epoch ms): the end of its
   latest "on" period, or the start if that hasn't ended. Null if never on. */
function lastOnAt(series) {
  const index = series.findLastIndex((point) => point.state === "on");
  if (index === -1) return null;
  const { last_changed, last_updated } = series[index + 1] ?? series[index];
  const ts = Date.parse(last_changed ?? last_updated);
  return Number.isFinite(ts) ? ts : null;
}

function entityIndexOf(store) {
  const runtime = runtimeOf(store);
  if (runtime.entityIndex) return runtime.entityIndex;
  const index = new Map();
  const bucket = (entityId) => {
    if (!entityId) return null;
    let entry = index.get(entityId);
    if (!entry) {
      entry = {
        tiles: [],
        stats: [],
        unraidStats: [],
        unraidEntity: false,
        scriptChips: [],
        zones: [],
        cameras: [],
      };
      index.set(entityId, entry);
    }
    return entry;
  };
  for (const tile of store.tiles) bucket(tile.entity)?.tiles.push(tile);
  for (const stat of store.stats) bucket(stat.entity)?.stats.push(stat);
  for (const stat of store.unraidStats) bucket(stat.entity)?.unraidStats.push(stat);
  for (const entity of unraidEntities) {
    const entry = bucket(entity);
    if (entry) entry.unraidEntity = true;
  }
  for (const chip of homeChips) {
    if (chip.domain === "script") bucket(chip.entity)?.scriptChips.push(chip);
  }
  for (const zone of store.zones) {
    for (const sensor of zone.sensors) bucket(sensor)?.zones.push(zone);
  }
  for (const camera of store.cameras) bucket(camera.entity)?.cameras.push(camera);
  runtime.entityIndex = index;
  return index;
}

/* Live HA mapping for the climate hero's target temperature ("Set to 23°").
   Spec: home-assistant/home.yaml → climate_set_temp. The stepper writes back
   via input_number.set_value, so polling must not clobber an edit mid-flight. */
const SET_TEMP_PATH = homeRuntime.targetTemperature.value;
// Read at call time (not frozen into a const) so the climate actions see the
// YAML mapping as it is now; home.yaml currently leaves it unset (null).
const setTempEntity = () => homeRuntime.targetTemperature.entity;
/* Whether the heating target is wired to an HA entity; unwired, the dial is
   display-only. */
export const isClimateTargetWired = () => Boolean(setTempEntity());
/* Bounds + step come from the helper: snap to the step grid and trim float
   drift (e.g. 21 + 0.5 → "21.5"), then re-clamp — a max that's off the step
   grid must win over the snap. */
function snapClimateTemp(store, targetValue) {
  const step = store.setTempStep || 0.5;
  const next = Math.min(store.setTempMax, Math.max(store.setTempMin, targetValue));
  const snapped = Number((Math.round(next / step) * step).toFixed(2));
  return Math.min(store.setTempMax, Math.max(store.setTempMin, snapped));
}

/* Live HA mappings for the climate hero status + "Running now" media row.
   Spec: home-assistant/home.yaml → climate_action, climate_area_name, media_*. */
const CLIMATE_STATUS = homeRuntime.climateStatus;
const CLIMATE_ENTITIES = new Set(
  Object.values(CLIMATE_STATUS)
    .map((mapping) => mapping.entity)
    .filter(Boolean),
);
const MEDIA_RUNTIME = homeRuntime.mediaPlayer;
const MEDIA_ENTITY = MEDIA_RUNTIME.state.entity;
const MEDIA_ENTITIES = new Set(
  Object.values(MEDIA_RUNTIME)
    .map((mapping) => mapping.entity)
    .filter(Boolean),
);
const NOTHING_PLAYING = "Nothing playing";

/* Live HA mapping for the Security page's armed hero + mode segmented control.
   Spec: home-assistant/security.yaml → alarm_state / alarm_mode_segment.
   Alarmo reports code_arm_required: false and no code_format, so the segments
   arm/disarm directly without a code prompt. */
const ALARM_ENTITY = securityAlarm.entity;
// HA alarm state → segment label. Transitional states (arming/pending) aren't
// listed — they resolve through Alarmo's arm_mode attribute instead, so the
// target segment stays highlighted through the exit delay.
const ALARM_STATE_TO_MODE = Object.fromEntries(
  Object.entries(securityAlarm.modes).map(([mode, config]) => [config.state, mode]),
);
const ALARM_MODE_TO_SERVICE = Object.fromEntries(
  Object.entries(securityAlarm.modes).map(([mode, config]) => [mode, config.service]),
);

/* Zone cards are data-driven from the `zones:` list in security.yaml (see
   securityZones / src/data/securitySpec.js). Each zone carries the YAML active
   states used by its card, timeline, browser alert, and HA background sync.
   A pushed sensor change re-evaluates its zone from the last-known state of
   the zone's other sensors (filled by polls and pushes) instead of a REST
   round trip per sensor, and also asks REST while a sibling is still unknown. */
/* Record a sensor's state unless the cache already holds a newer one — a slow
   poll response must not overwrite a push that arrived while it was in flight. */
function rememberZoneSensor(runtime, entityId, state) {
  const known = runtime.zoneSensorStates.get(entityId);
  if (Date.parse(state?.last_updated) < Date.parse(known?.last_updated)) return;
  runtime.zoneSensorStates.set(entityId, state);
}

/* Recompute a zone's display state from the newest known reading for each of
   its sensors in the cache. Returns true when at least one usable state exists. */
function evaluateZone(runtime, zone) {
  const states = zone.sensors
    .map((sensor) => runtime.zoneSensorStates.get(sensor)?.state)
    .filter((state) => state != null && state !== "unavailable" && state !== "unknown");
  if (!states.length) return false;
  zone.open = states.some((state) => zone.activeStates.includes(state));
  zone.known = true;
  zone.status = zone.open ? zone.statOn : zone.statOff;
  return true;
}

/* Recent-activity timeline: state changes over the last day for the alarm
   panel + every zone sensor (derived from the YAML, so new zones show up
   automatically), newest first, capped for the timeline. */
const ACTIVITY_WINDOW_MS = 24 * 3600 * 1000;
const ACTIVITY_LIMIT = 6;
/* Pushed alarm/zone changes refresh the timeline through a trailing window:
   the first push schedules one fetch ACTIVITY_PUSH_DELAY_MS later and later
   pushes ride along with it, so a busy motion sensor costs at most one 24h
   history download per window. A push landing just before the fetch may not
   be in HA's recorder yet; the next poll or push picks it up. */
const ACTIVITY_PUSH_DELAY_MS = 10000;

/* Quick-control tiles are fully data-driven from the YAML (see homeTiles /
   home-assistant/home.yaml). Each tile is a `light` (toggle + optional
   brightness fill bar), a `fan` (toggle + speed fill bar) or a `switch`
   (on/off). The tile actions below (toggleTile / previewLevel / setLevel /
   fetchTile) are keyed by tile id and dispatch on `domain` and `level`, so a
   new tile needs no code — just YAML. */

/* The fill bar's % for a state object; null when HA doesn't report one. */
function levelPct({ attribute, max }, state) {
  const value = state.attributes?.[attribute];
  return Number.isFinite(value) ? Math.round((value / max) * 100) : null;
}

/* Quick-stat tiles (homeStats / home.yaml `stat_*` elements) are read-only
   sensor values with a sparkline of recent history behind them. The history
   endpoint is heavier than /api/states, so it refreshes on its own slower
   cadence (HomeView polls refreshStatsHistory every STATS_HISTORY_POLL_MS)
   while the value itself rides the normal 30s states poll + live push. */
const SPARKLINE_POINTS = 48; // max points kept per stat's history series

/* Thin a numeric series to at most `limit` points, evenly spaced, always
   keeping the newest point so the sparkline's right edge is current. */
function downsample(values, limit) {
  if (values.length <= limit) return values;
  const step = (values.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, i) => values[Math.round(i * step)]);
}

// Default selected chip = the first scene-type chip (script chips only light up
// while running, so they can't be the default selection).
const DEFAULT_SCENE = homeChips.find((chip) => chip.domain === "scene")?.id ?? null;

/* Central interactive state for the dashboard. Static layout/content lives in
   the views and src/data; anything the user can toggle or step lives here so
   it survives navigation between screens. */
export const useDashboardStore = defineStore("dashboard", {
  // Readings start out empty (null) and the screens say so: a made-up value
  // can't be told apart from a real one.
  state: () => ({
    outdoorTemp: null,
    currentTemp: null,
    setTemp: null,
    setTempMin: homeRuntime.targetTemperature.min,
    setTempMax: homeRuntime.targetTemperature.max,
    setTempStep: homeRuntime.targetTemperature.step,
    scene: DEFAULT_SCENE, // selected scene chip id (scene-type chips)
    runningScenes: {}, // chip id → true while its script runs (script chips only)
    roomFilter: "all", // all | upstairs | downstairs (floor filter on the Rooms grid)
    securityMode: null,
    securityState: null, // raw HA alarm state
    // climate hero status (climate_action / climate_area_name in home.yaml)
    climateAction: null,
    // home "Running now" media row (media_* elements in home.yaml)
    mediaTitle: NOTHING_PLAYING,
    mediaSource: "",
    mediaArt: "", // resolved URL; "" falls back to the placeholder
    mediaState: "unknown",
    mediaDetails: {},
    // Per-element visibility, sourced directly from home-assistant/home.yaml
    // (element id → boolean). Set `display: false` on an element in that YAML to
    // hide it; a running-now row hides entirely once all its fields are hidden.
    display: { ...homeDisplay },
    // Quick-control tiles, built from the YAML spec (homeTiles). Each gets the
    // runtime fields the UI toggles: `on` and (for brightness lights) `pct`.
    tiles: homeTiles.map((tile) => ({ ...tile, on: false, pct: 0 })),
    // Quick-stat tiles, built from the YAML spec (homeStats). Each gets the
    // runtime fields the polls update: the current `value` (null until read)
    // and the sparkline `history` series (empty until fetched).
    stats: homeStats.map((stat) => ({ ...stat, value: null, active: false, history: [] })),
    // Unraid page (unraid.yaml): its stat tiles, plus the raw state object of
    // every other entity it shows (entity id → state; absent until fetched).
    unraidStats: unraidStats.map((stat) => ({ ...stat, value: null, history: [] })),
    unraidStates: {},
    // Security zone cards, built from the YAML spec (securityZones). Each gets
    // the runtime fields the poll updates: `open`, its `status` label, and
    // `known` (false until a sensor has been read).
    zones: securityZones.map((zone) => ({
      ...zone,
      open: false,
      known: false,
      status: "Unknown",
    })),
    // Security camera tiles (securityCameras). Wired tiles get a live flag and
    // a resolved still-image URL; unwired ones keep the placeholder gradient.
    cameras: securityCameras.map((camera) => ({ ...camera, live: false, img: "" })),
    // Recent security activity from HA history ({ id, when, title, warn });
    // empty until fetched.
    activity: [],
    pendingCommand: "",
    lastCommandError: "",
  }),
  actions: {
    async fetchOutdoorTemp(map) {
      const { entity, value } = homeRuntime.outdoorTemperature;
      if (!entity) return;
      try {
        const state = await stateOf(entity, map);
        const raw = String(readValue(state, value) ?? "").trim();
        const temperature = Number(raw);
        this.outdoorTemp =
          raw && Number.isFinite(temperature)
            ? { value: temperature, unit: state.attributes?.unit_of_measurement || "°" }
            : null;
      } catch {
        this.outdoorTemp = null;
      }
    },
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
      if (!setTempEntity()) return; // unwired in YAML
      try {
        const state = await stateOf(setTempEntity(), map);
        const min = Number(state.attributes?.min);
        const max = Number(state.attributes?.max);
        const step = Number(state.attributes?.step);
        if (Number.isFinite(min)) this.setTempMin = min;
        if (Number.isFinite(max)) this.setTempMax = max;
        if (Number.isFinite(step) && step > 0) this.setTempStep = step;

        if (editsOf(this).blocks("climate", () => this.fetchSetTemp())) return;
        const value = Number(readValue(state, SET_TEMP_PATH));
        if (Number.isFinite(value)) this.setTemp = value;
      } catch {
        // not connected / offline — keep the current value
      }
    },
    /* Step the target temperature by one helper-step in `direction` (+1/-1). */
    nudgeTemp(direction) {
      if (this.setTemp === null) return; // not read yet — nothing to step from
      this.setClimateTemp(this.setTemp + direction * (this.setTempStep || 0.5));
    },
    /* Move the target while dragging the dial — visual only, no HA write yet.
       The edit guard keeps a poll from reverting the value mid-drag. An
       unwired or not yet read target leaves the dial display-only. */
    previewClimateTemp(targetValue) {
      if (!setTempEntity() || this.setTemp === null) return;
      const runtime = runtimeOf(this);
      runtime.setTempPreview ??= this.setTemp;
      this.setTemp = snapClimateTemp(this, targetValue);
      editsOf(this).touch("climate");
    },
    /* Abandon an uncommitted preview (interrupted gesture, dial unmounted
       mid-drag): restore the value from before it and send nothing. */
    cancelClimatePreview() {
      const runtime = runtimeOf(this);
      if (runtime.setTempPreview === null) return;
      this.setTemp = runtime.setTempPreview;
      runtime.setTempPreview = null;
      editsOf(this).clear("climate");
    },
    /* Commit the target temperature (stepper, keyboard, or dial release),
       optimistically, then push it to HA once. No-op when the target isn't
       wired or the snapped value hasn't changed from before the edit. */
    setClimateTemp(targetValue) {
      if (!setTempEntity()) return;
      const runtime = runtimeOf(this);
      const previous = runtime.setTempPreview ?? this.setTemp;
      runtime.setTempPreview = null;
      this.setTemp = snapClimateTemp(this, targetValue);
      if (this.setTemp === previous) return;
      editsOf(this).touch("climate");
      return runStoreCommand(this, "climate-target", {
        execute: () =>
          executeCommand({
            domain: "input_number",
            service: "set_value",
            data: { entity_id: setTempEntity(), value: this.setTemp },
            label: "Set heating target",
          }),
        rollback: () => {
          this.setTemp = previous;
        },
        failureMessage: "Heating command failed.",
      });
    },
    /* Pull the climate hero status (the "HEATING" label) from HA.
       Prefers hvac_action; falls back to the hvac mode for thermostats (like
       this one) that don't report an action attribute. */
    async fetchClimateStatus(map) {
      const { action } = await runtimeValues(CLIMATE_STATUS, map);
      if (action != null) this.climateAction = String(action);
    },
    /* Pull the "Running now" media row (title, source, play state) from HA.
       Guards the play state briefly after a tap so a poll can't flip the icon
       back while media_play_pause is still propagating. */
    async fetchMedia(map) {
      const { art, title, source, state, details } = await runtimeValues(
        { ...MEDIA_RUNTIME, details: { entity: MEDIA_ENTITY, value: "attributes" } },
        map,
      );
      if (details !== undefined) this.mediaDetails = details ?? {};
      // null = player read but the attribute is absent (playback stopped);
      // undefined = player not in this map → keep the current value
      if (title !== undefined) this.mediaTitle = String(title ?? NOTHING_PLAYING);
      if (source !== undefined) this.mediaSource = String(source ?? "");
      if (art !== undefined) this.mediaArt = resolveImageUrl(art);
      if (state == null) return;
      if (editsOf(this).blocks("media", () => this.fetchMedia())) return;
      this.mediaState = String(state);
    },
    /* Refresh every wired quick-control tile from HA (called on mount + poll). */
    refreshTiles(map) {
      for (const tile of this.tiles) {
        if (tile.entity) this.fetchTile(tile.id, map);
      }
    },
    /* Pull one tile's live state from HA. Dimmable lights and fans also read
       their level (the fill bar shows the % while on). Skips the update briefly
       after a local edit so a poll can't revert it mid-write. */
    async fetchTile(id, map) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile || !tile.entity) return;
      try {
        const state = await stateOf(tile.entity, map);
        if (editsOf(this).blocks(`tile:${id}`, () => this.fetchTile(id))) return;
        tile.on = state.state === "on";
        if (tile.level) tile.pct = (tile.on && levelPct(tile.level, state)) || 0;
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Refresh the Unraid page from HA. "unavailable" is stored as-is so the
       page can say the server is offline instead of showing old readings. */
    refreshUnraid(map) {
      this.refreshStats(map, "unraidStats");
      for (const entity of unraidEntities) this.fetchUnraidState(entity, map);
    },
    async fetchUnraidState(entity, map) {
      try {
        this.unraidStates[entity] = await stateOf(entity, map);
      } catch {
        // not connected / offline — keep the current state
      }
    },
    /* Refresh every stat value in a group (`stats` = Home, `unraidStats`) from
       HA (called on mount + poll). */
    refreshStats(map, group = "stats") {
      for (const stat of this[group]) {
        if (stat.entity) this.fetchStat(stat.id, map, group);
      }
    },
    /* Pull one quick-stat's current value from HA. Sensor stats keep the
       existing value when HA is unreachable or the state isn't numeric (e.g.
       "unavailable" mid-speedtest). Event stats store the latest matching
       event timestamp (epoch ms) so a later non-matching event type (e.g.
       "vehicle" after "person") never clears or overwrites it. Binary sensor
       stats store when the sensor was last on. */
    async fetchStat(id, map, group = "stats") {
      const stat = this[group].find((s) => s.id === id);
      if (!stat || !stat.entity) return;
      try {
        const state = await stateOf(stat.entity, map);
        if (stat.domain === "event") {
          if (stat.eventType && state.attributes?.event_type !== stat.eventType) return;
          const ts = Date.parse(readValue(state, stat.valuePath));
          if (Number.isFinite(ts) && (stat.value == null || ts > stat.value)) {
            stat.value = ts;
          }
          return;
        }
        if (stat.domain === "binary_sensor") {
          const on = readValue(state, stat.valuePath) === "on";
          // Only the start and end of an "on" are sightings: sensors also turn
          // "off" when Home Assistant restarts.
          if (on || stat.active) {
            const ts = Date.parse(state.last_changed);
            if (Number.isFinite(ts) && (stat.value == null || ts > stat.value)) stat.value = ts;
          }
          stat.active = on;
          return;
        }
        const value = Number(readValue(state, stat.valuePath));
        if (Number.isFinite(value)) stat.value = value;
      } catch {
        // not connected / offline — keep the current value
      }
    },
    /* Rebuild a group's sparkline series, and back-fill the timestamps of its
       event and binary sensor stats, from HA history. Each kind runs as its own
       /api/history request so only event entities pay for attributes. */
    async refreshStatsHistory(group = "stats") {
      const runtime = runtimeOf(this);
      const stats = this[group].filter((stat) => stat.entity);
      if (!stats.length || runtime.statsHistoryBusy.has(group)) return;
      runtime.statsHistoryBusy.add(group);
      const ofDomain = (domain) => stats.filter((stat) => stat.domain === domain);
      try {
        // allSettled: offline / not connected keeps the current values
        await Promise.allSettled([
          this.refreshSparklines(ofDomain("sensor")),
          this.refreshLastEvents(ofDomain("event")),
          this.refreshLastOn(ofDomain("binary_sensor")),
        ]);
      } finally {
        runtime.statsHistoryBusy.delete(group);
      }
    },
    async refreshSparklines(stats) {
      const now = Date.now();
      const seriesByEntity = await fetchStatSeries(stats);
      for (const stat of stats) {
        const series = seriesByEntity[stat.entity];
        if (!series) continue;
        const startMs = now - stat.hours * 3600 * 1000;
        const values = [];
        for (const point of series) {
          const value = Number(point.state);
          if (!Number.isFinite(value)) continue; // unavailable/unknown gaps
          const when = new Date(point.last_changed ?? point.last_updated).getTime();
          // keep the state-at-window-start point (anchors the left edge) but
          // drop anything genuinely older that a wider sibling window pulled in
          if (Number.isNaN(when) || (when < startMs && values.length > 0)) continue;
          values.push(value);
        }
        stat.history = downsample(values, SPARKLINE_POINTS);
      }
    },
    /* Find each stat's latest matching event in the history of its event
       entity (`entityKey` picks which of the stat's entities that is). */
    async refreshLastEvents(stats, entityKey = "entity") {
      const seriesByEntity = await fetchStatSeries(stats, entityKey, { includeAttributes: true });
      for (const stat of stats) {
        for (const point of seriesByEntity[stat[entityKey]] ?? []) {
          if (stat.eventType && point.attributes?.event_type !== stat.eventType) continue;
          const ts = Date.parse(readValue(point, stat.valuePath));
          if (Number.isFinite(ts) && (stat.value == null || ts > stat.value)) stat.value = ts;
        }
      }
    },
    /* Find when each binary sensor was last on. History outranks a live value,
       which can be late when the "off" was missed while the app was closed. */
    async refreshLastOn(stats) {
      const seriesByEntity = await fetchStatSeries(stats);
      for (const stat of stats) {
        const latest = lastOnAt(seriesByEntity[stat.entity] ?? []);
        if (latest !== null && !stat.active) stat.value = latest;
      }
      await this.refreshLastEvents(
        stats.filter((stat) => stat.value == null && stat.fallbackEntity),
        "fallbackEntity",
      );
    },
    /* Move the fill bar while dragging — visual only, no HA write yet. */
    previewLevel(id, pct) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile) return;
      const runtime = runtimeOf(this);
      bumpTileLevelSeq(runtime, id);
      runtime.levelPreviews[id] ??= { on: tile.on, pct: tile.pct };
      tile.pct = Math.min(100, Math.max(0, Math.round(pct)));
      tile.on = true;
      editsOf(this).touch(`tile:${id}`);
    },
    /* Abandon an uncommitted level preview (the browser took the gesture,
       or the view unmounted mid-drag): restore it and send nothing. */
    cancelLevelPreview(id) {
      const tile = this.tiles.find((t) => t.id === id);
      const runtime = runtimeOf(this);
      const previous = runtime.levelPreviews[id];
      if (!tile || !previous) return;
      delete runtime.levelPreviews[id];
      tile.on = previous.on;
      tile.pct = previous.pct;
      editsOf(this).clear(`tile:${id}`);
    },
    /* Commit a brightness or fan speed to HA (turn_on with the level as a
       percentage; 0 turns it off). Called on release / keyboard adjust. */
    setLevel(id, pct) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile?.entity || !tile.level) return;
      const runtime = runtimeOf(this);
      bumpTileLevelSeq(runtime, id);
      const previous = runtime.levelPreviews[id] ?? { on: tile.on, pct: tile.pct };
      delete runtime.levelPreviews[id];
      const value = Math.min(100, Math.max(0, Math.round(pct)));
      tile.pct = value;
      tile.on = value > 0;
      editsOf(this).touch(`tile:${id}`);
      const service = value > 0 ? "turn_on" : "turn_off";
      const data =
        value > 0
          ? { entity_id: tile.entity, [tile.level.field]: value }
          : { entity_id: tile.entity };
      return runStoreCommand(this, `tile:${id}`, {
        execute: () =>
          executeCommand({
            domain: tile.domain,
            service,
            data,
            label: `Set ${tile.name} ${tile.level.name}`,
          }),
        rollback: () => {
          tile.on = previous.on;
          tile.pct = previous.pct;
        },
        failureMessage: `${tile.name} command failed.`,
      });
    },
    /* Play/pause the real media player, optimistically flipping the icon. */
    controlMedia(service, data = {}) {
      return runStoreCommand(this, service, {
        execute: () =>
          executeCommand({
            domain: "media_player",
            service,
            data: { ...data, entity_id: MEDIA_ENTITY },
            label: service.replaceAll("_", " "),
          }),
        failureMessage: "Media command failed.",
      });
    },
    toggleMediaPlayer() {
      const previous = this.mediaState;
      this.mediaState = this.mediaState === "playing" ? "paused" : "playing";
      editsOf(this).touch("media");
      return runStoreCommand(this, "media", {
        execute: () =>
          executeCommand({
            domain: "media_player",
            service: "media_play_pause",
            data: { entity_id: MEDIA_ENTITY },
            label: "Toggle media playback",
          }),
        rollback: () => {
          this.mediaState = previous;
        },
        failureMessage: "Media command failed.",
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
        return runStoreCommand(this, `script:${id}`, {
          execute: () =>
            executeCommand({
              domain: "script",
              service: wasRunning ? "turn_off" : "turn_on",
              data: { entity_id: action.entity },
              label: `${wasRunning ? "Stop" : "Run"} ${action.label}`,
            }),
          rollback: () => {
            this.runningScenes[id] = wasRunning;
          },
          failureMessage: `${action.label} command failed.`,
        });
      }
      const previous = this.scene;
      this.scene = id; // scene chip (or unconfigured) → selected highlight
      if (action.entity) {
        // one key for the whole row: only the latest tap may move the highlight back
        return runStoreCommand(this, "scene-row", {
          execute: () =>
            executeCommand({
              domain: "scene",
              service: "turn_on",
              data: { entity_id: action.entity },
              label: `Activate ${action.label}`,
            }),
          rollback: () => {
            this.scene = previous;
          },
          failureMessage: `${action.label} command failed.`,
        });
      }
    },
    /* Refresh which script chips are currently running (catches scripts started
       elsewhere); scene chips have no running state. */
    async fetchSceneStates(map) {
      await Promise.all(
        homeChips
          .filter((chip) => chip.domain === "script" && chip.entity)
          .map(async (chip) => {
            try {
              const state = await stateOf(chip.entity, map);
              this.runningScenes[chip.id] = state.state === "on";
            } catch {
              // not connected / offline — keep current value
            }
          }),
      );
    },
    setRoomFilter(filter) {
      this.roomFilter = filter;
    },
    dismissCommandError() {
      this.lastCommandError = "";
    },
    /* Pull the alarm panel state from HA and map it onto the Off/Home/Away/
       Night segmented control. While arming/pending, Alarmo's arm_mode
       attribute names the target mode, so the tapped segment stays active
       through the exit delay. Skips the update briefly after a tap so a poll
       can't revert an in-flight arm/disarm. */
    async fetchAlarm(map) {
      try {
        const state = await stateOf(ALARM_ENTITY, map);
        if (editsOf(this).blocks("alarm", () => this.fetchAlarm())) return;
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
      const runtime = runtimeOf(this);
      const startMs = Date.now() - ACTIVITY_WINDOW_MS;
      if (runtime.activityBusy) return; // previous fetch still in flight — don't stack
      runtime.activityBusy = true;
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
              if (state === securityAlarm.triggeredState) {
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
              const open = zone.activeStates.includes(state);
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
        runtime.activityBusy = false;
      }
    },
    /* Refresh one camera tile from HA. */
    async fetchCamera(camera, map) {
      if (!camera?.entity) return;
      try {
        const state = await stateOf(camera.entity, map);
        camera.live = state.state === "streaming" || state.state === "recording";
        camera.img = resolveImageUrl(readValue(state, "attributes.entity_picture"));
      } catch {
        // not connected / offline — keep current values
      }
    },
    /* Refresh every wired camera tile from HA (called on mount + poll). The
       LIVE badge tracks the camera state (streaming/recording) and the tile
       background uses the entity_picture still — its access token rotates, so
       re-resolving each poll also refreshes the thumbnail. */
    async fetchCameras(map) {
      await Promise.all(this.cameras.map((camera) => this.fetchCamera(camera, map)));
    },
    /* Refresh every zone card from HA (called on mount + poll). */
    refreshZones(map) {
      const runtime = runtimeOf(this);
      for (const zone of this.zones) {
        // a full states map also tells us which sensors HA doesn't have
        // (null), so pushes for their siblings needn't fall back to REST
        if (map) {
          for (const sensor of zone.sensors)
            rememberZoneSensor(runtime, sensor, map[sensor] ?? null);
        }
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
      const runtime = runtimeOf(this);
      const results = await Promise.allSettled(zone.sensors.map((sensor) => stateOf(sensor, map)));
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          rememberZoneSensor(runtime, zone.sensors[index], result.value);
        }
      });
      // Always evaluate from the timestamp-ordered cache so concurrent cached
      // and REST reads can't overwrite a newer push with stale data.
      evaluateZone(runtime, zone);
    },
    /* Tap a segment: optimistically select it, then arm/disarm Alarmo through
       the matching alarm_control_panel service (no code — Alarmo is configured
       with code_arm_required: false). */
    async setSecurityMode(mode) {
      const config = securityAlarm.modes[mode];
      const service = ALARM_MODE_TO_SERVICE[mode];
      if (!service) return;
      const previousMode = this.securityMode;
      const previousState = this.securityState;
      this.lastCommandError = "";
      this.pendingCommand = mode;
      // arming is a user gesture — the moment browsers allow asking for the
      // notification permission that security alerts need
      if (mode !== "Off") ensureNotifyPermission();
      this.securityMode = mode;
      this.securityState = mode === "Off" ? config.state : "arming";
      editsOf(this).touch("alarm");
      // only the latest tap may roll back or clear the pending state, so a
      // stale failure can't overwrite a newer mode the user already chose
      const runtime = runtimeOf(this);
      const commandId = ++runtime.alarmCommandId;
      const isLatest = () => runtime.alarmCommandId === commandId;
      let failed = false;
      runtime.alarmInFlight++;
      try {
        const result = await executeCommand({
          domain: "alarm_control_panel",
          service,
          data: { entity_id: ALARM_ENTITY },
          label: `${mode === "Off" ? "Disarm" : `Arm ${mode}`} security system`,
          confirmMessage: config?.confirm,
        });
        if (result?.cancelled) {
          failed = true;
          if (isLatest()) {
            this.securityMode = previousMode;
            this.securityState = previousState;
          }
        }
        return result;
      } catch (err) {
        failed = true;
        const message = err?.message ?? "Security command failed.";
        if (isLatest()) {
          this.securityMode = previousMode;
          this.securityState = previousState;
          this.lastCommandError = message;
        }
        return { error: message };
      } finally {
        runtime.alarmInFlight--;
        if (isLatest()) this.pendingCommand = "";
        // The rollback values above are what the screen showed before this
        // tap, which may itself have been an optimistic value from a command
        // that also failed. Once nothing is in flight, re-read the real state.
        if (failed && runtime.alarmInFlight === 0) {
          editsOf(this).clear("alarm");
          this.fetchAlarm();
        }
      }
    },
    /* Toggle a quick-control tile on/off, optimistically, then tell HA. Writes
       through the tile's own domain (e.g. light.turn_on/off); turning a light or
       fan on with no level lets HA restore its previous one.
       A tile with no entity just flips locally (design fallback). */
    toggleTile(id) {
      const tile = this.tiles.find((t) => t.id === id);
      if (!tile) return;
      const runtime = runtimeOf(this);
      const seq = bumpTileLevelSeq(runtime, id);
      const previous = { on: tile.on, pct: tile.pct };
      delete runtime.levelPreviews[id];
      tile.on = !tile.on;
      if (!tile.on && tile.level) tile.pct = 0; // off → empty the bar
      if (!tile.entity) return;
      editsOf(this).touch(`tile:${id}`);
      return runStoreCommand(this, `tile:${id}`, {
        execute: () =>
          executeCommand({
            domain: tile.domain,
            service: tile.on ? "turn_on" : "turn_off",
            data: { entity_id: tile.entity },
            label: `${tile.on ? "Turn on" : "Turn off"} ${tile.name}`,
          }),
        rollback: () => {
          tile.on = previous.on;
          tile.pct = previous.pct;
        },
        failureMessage: `${tile.name} command failed.`,
      }).then((result) => {
        // turning a light or fan on restores its previous level in HA —
        // read it back right away so the fill bar doesn't sit at 0% until
        // the guard window lets the next poll through
        if (!result?.error && !result?.cancelled && tile.on && tile.level) {
          fetchState(tile.entity)
            .then((state) => {
              if (!tile.on || runtime.tileLevelSeq.get(id) !== seq) return;
              const pct = levelPct(tile.level, state);
              if (state.state === "on" && pct !== null) tile.pct = pct;
            })
            .catch(() => {
              // command succeeded; the next poll can fill in the level
            });
        }
        return result;
      });
    },
    /* Start the live push connection (App.jsx calls this once on mount).
       Pushed state changes land in the same fetch actions the polls use; each
       (re)connect does a full refresh to catch changes that happened while the
       socket was down. The views' 30s polls stay as the initial load + offline
       fallback. */
    connectLive() {
      const runtime = runtimeOf(this);
      if (runtime.liveWired) return;
      runtime.liveWired = true;
      onStateChange((entityId, state) => this.applyStateChange(entityId, state));
      onLiveConnect(async () => {
        // pushes were missed while the socket was down (backgrounded app, hub
        // switch), so cached zone siblings may be stale — start over
        runtime.zoneSensorStates.clear();
        const map = await fetchStatesMap().catch(() => null);
        if (!map) return;
        this.fetchOutdoorTemp(map);
        this.fetchCurrentTemp(map);
        this.fetchSetTemp(map);
        this.fetchClimateStatus(map);
        this.fetchMedia(map);
        this.refreshTiles(map);
        this.refreshStats(map);
        this.refreshUnraid(map);
        this.fetchSceneStates(map);
        this.fetchAlarm(map);
        this.refreshZones(map);
        this.fetchCameras(map);
        this.fetchActivity();
      });
    },
    /* Refresh the activity timeline after a pushed alarm/zone change, at most
       once per ACTIVITY_PUSH_DELAY_MS (see activityPushTimer). A fetch still
       in flight when the window closes would skip this run, so wait it out. */
    scheduleActivityRefresh() {
      const runtime = runtimeOf(this);
      if (runtime.activityPushTimer) return; // the pending run will include this change
      const run = () => {
        if (runtime.activityBusy) {
          runtime.activityPushTimer = setTimeout(run, ACTIVITY_PUSH_DELAY_MS);
          return;
        }
        runtime.activityPushTimer = null;
        this.fetchActivity();
      };
      runtime.activityPushTimer = setTimeout(run, ACTIVITY_PUSH_DELAY_MS);
    },
    /* Route one pushed state change to every element it feeds — one entity
       can back several (e.g. the climate hero and a stat tile), so there are
       no early returns between consumers. A single-entity map reuses the
       fetch actions unchanged — entities the action also reads but that
       aren't in the map just keep their current values (stateOf rejects, the
       action catches). Zones are re-evaluated synchronously from the
       last-known state of all their sensors (no REST unless one is unknown). */
    applyStateChange(entityId, state) {
      const runtime = runtimeOf(this);
      const mini = { [entityId]: state };
      if (entityId === homeRuntime.outdoorTemperature.entity) this.fetchOutdoorTemp(mini);
      if (entityId === CURRENT_TEMP_ENTITY) this.fetchCurrentTemp(mini);
      if (entityId && entityId === setTempEntity()) this.fetchSetTemp(mini);
      if (entityId === ALARM_ENTITY) {
        if (
          state.state === securityAlarm.triggeredState &&
          this.securityState !== securityAlarm.triggeredState &&
          shouldNotifyAlarm(getPrefs())
        ) {
          securityAlert("alarm", "Alarm triggered", "The security system has been triggered.");
        }
        this.fetchAlarm(mini);
        this.scheduleActivityRefresh(); // arm/disarm/trigger shows up in the timeline
      }
      if (CLIMATE_ENTITIES.has(entityId)) this.fetchClimateStatus(mini);
      if (MEDIA_ENTITIES.has(entityId)) this.fetchMedia(mini);
      const consumers = entityIndexOf(this).get(entityId);
      if (!consumers) return;
      for (const tile of consumers.tiles) this.fetchTile(tile.id, mini);
      for (const stat of consumers.stats) this.fetchStat(stat.id, mini);
      for (const stat of consumers.unraidStats) this.fetchStat(stat.id, mini, "unraidStats");
      if (consumers.unraidEntity) this.fetchUnraidState(entityId, mini);
      for (const chip of consumers.scriptChips) {
        this.runningScenes[chip.id] = state.state === "on";
      }
      if (consumers.zones.length) {
        const prefs = getPrefs();
        const armed = securityAlarm.armedStates.includes(this.securityState);
        rememberZoneSensor(runtime, entityId, state);
        for (const zone of consumers.zones) {
          const wasOpen = zone.open;
          // Evaluate synchronously so multiple sensor pushes in one batch see
          // the updated zone.open and can't fire duplicate alerts.
          evaluateZone(runtime, zone);
          if (
            !wasOpen &&
            zone.activeStates.includes(state.state) &&
            shouldNotifyZone(prefs, zone.id, armed)
          ) {
            securityAlert(
              zone.id,
              `${zone.name} ${zone.statOn.toLowerCase()}`,
              armed ? "The security system is armed." : "Zone activity.",
            );
          }
          if (!zone.sensors.every((sensor) => runtime.zoneSensorStates.has(sensor))) {
            this.fetchZone(zone.id);
          }
        }
        this.scheduleActivityRefresh(); // opened/closed shows up in the timeline
      }
      for (const camera of consumers.cameras) this.fetchCamera(camera, mini);
    },
  },
});
