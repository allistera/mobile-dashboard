import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createPinia, setActivePinia } from "pinia";
import { getCommandAudit, saveConfig } from "../services/homeAssistant.js";
import { homeRuntime } from "../data/homeSpec.js";
import { unraidDisks } from "../data/unraidSpec.js";
import { useDashboardStore } from "./dashboard.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

/* HA is unconfigured in tests (no localStorage connection), so every
   callService inside the actions rejects and is swallowed by the actions'
   own catch handlers — exactly the app's offline behaviour. These tests pin
   down the optimistic local state the UI renders. */

describe("setClimateTemp", () => {
  let store;
  const yamlEntity = homeRuntime.targetTemperature.entity;
  const setValueCommands = () =>
    getCommandAudit().filter((entry) => entry.command === "input_number.set_value");

  beforeEach(() => {
    // home.yaml leaves climate_set_temp unwired; wire a helper for these tests
    homeRuntime.targetTemperature.entity = "input_number.test_heating_target";
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    setActivePinia(createPinia());
    store = useDashboardStore();
    // the input_number helper's real config, as fetchSetTemp would apply it
    store.setTempMin = 15;
    store.setTempMax = 25;
    store.setTempStep = 0.5;
  });

  afterEach(() => {
    homeRuntime.targetTemperature.entity = yamlEntity;
    vi.unstubAllGlobals();
  });

  it("previews a dial drag locally without sending a command", () => {
    store.setTemp = 20;
    store.previewClimateTemp(21.3);
    store.previewClimateTemp(22.6);
    expect(store.setTemp).toBe(22.5);
    expect(setValueCommands()).toHaveLength(0);
    store.setClimateTemp(20); // release back at the start: still nothing to send
    expect(setValueCommands()).toHaveLength(0);
  });

  it("commits a dial drag with a single command", async () => {
    saveConfig({ url: "https://ha.example", token: "token" });
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    store.setTemp = 20;
    store.previewClimateTemp(21.3);
    store.previewClimateTemp(22.6);
    await store.setClimateTemp(22.6);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      entity_id: "input_number.test_heating_target",
      value: 22.5,
    });
    expect(store.setTemp).toBe(22.5);
    expect(store.lastCommandError).toBe("");
  });

  it("cancelling a drag restores the previous target without a command", () => {
    store.setTemp = 20;
    store.previewClimateTemp(23);
    store.cancelClimatePreview();
    expect(store.setTemp).toBe(20);
    expect(setValueCommands()).toHaveLength(0);
    // the abandoned preview no longer counts as "before the edit"
    store.setTemp = 22; // e.g. HA changed it elsewhere
    store.setClimateTemp(20);
    expect(setValueCommands()).toHaveLength(1);
  });

  it("sends nothing when the snapped value is unchanged", async () => {
    store.setTemp = 23;
    await store.setClimateTemp(23.1);
    store.previewClimateTemp(24);
    await store.setClimateTemp(23); // dragged away and back
    expect(store.setTemp).toBe(23);
    expect(setValueCommands()).toHaveLength(0);
  });

  it("is a no-op when the target entity is not configured", async () => {
    homeRuntime.targetTemperature.entity = null;
    store.setTemp = 23;
    store.previewClimateTemp(20);
    await store.setClimateTemp(24);
    store.nudgeTemp(1);
    expect(store.setTemp).toBe(23);
    expect(store.lastCommandError).toBe("");
    expect(setValueCommands()).toHaveLength(0);
  });

  it("snaps to the step grid without float drift", () => {
    store.setClimateTemp(22.34);
    expect(store.setTemp).toBe(22.5);
    store.setClimateTemp(21.1);
    expect(store.setTemp).toBe(21);
  });

  it("clamps to the helper bounds", () => {
    store.setClimateTemp(30);
    expect(store.setTemp).toBe(25);
    store.setClimateTemp(3);
    expect(store.setTemp).toBe(15);
  });

  it("re-clamps when the max is off the step grid", () => {
    store.setTempMax = 24.3;
    store.setClimateTemp(24.3); // snap would round up to 24.5 — max must win
    expect(store.setTemp).toBeLessThanOrEqual(24.3);
  });

  it("nudgeTemp steps by one helper step in either direction", () => {
    store.setTemp = 23;
    store.nudgeTemp(1);
    expect(store.setTemp).toBe(23.5);
    store.nudgeTemp(-1);
    expect(store.setTemp).toBe(23);
  });

  it("nudgeTemp stops at the bounds", () => {
    store.setTemp = 25;
    store.nudgeTemp(1);
    expect(store.setTemp).toBe(25);
    store.setTemp = 15;
    store.nudgeTemp(-1);
    expect(store.setTemp).toBe(15);
  });

  it("rolls back a target temperature that Home Assistant did not accept", async () => {
    const previous = store.setTemp;
    await store.setClimateTemp(24);
    expect(store.setTemp).toBe(previous);
    expect(store.lastCommandError).toBe("Home Assistant is not connected.");
  });
});

describe("optimistic device commands", () => {
  it("rolls back media, tile, and brightness state when Home Assistant is offline", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const tile = store.tiles.find((item) => item.level);
    const previousMediaState = store.mediaState;
    const previousTile = { on: tile.on, pct: tile.pct };

    await store.toggleMediaPlayer();
    expect(store.mediaState).toBe(previousMediaState);

    await store.toggleTile(tile.id);
    expect({ on: tile.on, pct: tile.pct }).toEqual(previousTile);

    store.previewLevel(tile.id, 60);
    await store.setLevel(tile.id, 60);
    expect({ on: tile.on, pct: tile.pct }).toEqual(previousTile);
  });
});

describe("before Home Assistant has reported anything", () => {
  it("claims no readings, alarm state, zone state or media", () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    expect(store.currentTemp).toBeNull();
    expect(store.setTemp).toBeNull();
    expect(store.climateAction).toBeNull();
    expect(store.securityMode).toBeNull();
    expect(store.securityState).toBeNull();
    expect(store.mediaTitle).toBe("Nothing playing");
    expect(store.stats.map((stat) => stat.value)).toEqual(store.stats.map(() => null));
    expect(new Set(store.zones.map((zone) => zone.status))).toEqual(new Set(["Unknown"]));
  });
});

describe("readings ignored just after a local edit", () => {
  let store;
  let haState;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("confirm", () => true);
    setActivePinia(createPinia());
    store = useDashboardStore();
    saveConfig({ url: "https://ha.example", token: "token" });
    vi.stubGlobal(
      "fetch",
      async (url) => new Response(JSON.stringify(url.includes("/states/") ? haState : [])),
    );
  });
  afterEach(async () => {
    await vi.runOnlyPendingTimersAsync(); // the timeline refresh is shared between stores
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the alarm as armed even when that push arrives right after the tap", async () => {
    haState = { state: "armed_home", attributes: {} };
    await store.setSecurityMode("Home");
    await vi.advanceTimersByTimeAsync(1000);
    store.applyStateChange("alarm_control_panel.alarmo", haState);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.securityState).toBe("arming");
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.securityState).toBe("armed_home");
  });

  it("catches up with a tile switched elsewhere right after a tap", async () => {
    haState = { state: "off", attributes: {} };
    const tile = store.tiles.find((item) => !item.level);
    await store.toggleTile(tile.id);
    await vi.advanceTimersByTimeAsync(3000);
    store.applyStateChange(tile.entity, haState);
    await vi.advanceTimersByTimeAsync(0);
    expect(tile.on).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(tile.on).toBe(false);
  });
});

describe("fan tiles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the fan's speed and sets it as a percentage", async () => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    setActivePinia(createPinia());
    const store = useDashboardStore();
    saveConfig({ url: "https://ha.example", token: "token" });
    const calls = [];
    vi.stubGlobal("fetch", async (url, options) => {
      calls.push([url, JSON.parse(options.body)]);
      return new Response("[]");
    });
    const tile = store.tiles.find((item) => item.domain === "fan");
    const reading = (state, percentage) => ({
      [tile.entity]: { state, attributes: { percentage } },
    });
    await store.fetchTile(tile.id, reading("on", 66));
    expect(tile).toMatchObject({ on: true, pct: 66 });
    await store.fetchTile(tile.id, reading("off", 0));
    expect(tile).toMatchObject({ on: false, pct: 0 });

    await store.setLevel(tile.id, 33);
    await store.setLevel(tile.id, 0);
    expect(calls).toEqual([
      ["https://ha.example/api/services/fan/turn_on", { entity_id: tile.entity, percentage: 33 }],
      ["https://ha.example/api/services/fan/turn_off", { entity_id: tile.entity }],
    ]);
  });
});

describe("brightness writes", () => {
  it("returns to the real level when two writes in a row fail", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const tile = store.tiles.find((item) => item.level);
    Object.assign(tile, { on: true, pct: 50 });
    await Promise.all([store.setLevel(tile.id, 80), store.setLevel(tile.id, 20)]);
    expect(tile).toMatchObject({ on: true, pct: 50 });
  });

  it("restores an abandoned drag without sending anything", () => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const tile = store.tiles.find((item) => item.level);
    Object.assign(tile, { on: true, pct: 50 });
    store.previewLevel(tile.id, 90);
    store.cancelLevelPreview(tile.id);
    expect(tile).toMatchObject({ on: true, pct: 50 });
    expect(getCommandAudit()).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe("cancelled confirmations", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rolls a tile back when a YAML-configured confirmation is cancelled", async () => {
    const { commandPolicy } = await import("../data/securitySpec.js");
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const tile = store.tiles.find((item) => item.entity && item.domain === "light");
    expect(tile).toBeDefined();
    tile.on = false;
    commandPolicy.confirmations["light.turn_on"] = "Turn it on?";
    vi.stubGlobal("confirm", () => false);
    try {
      const result = await store.toggleTile(tile.id);
      expect(result).toEqual({ cancelled: true });
      expect(tile.on).toBe(false);
      expect(store.lastCommandError).toBe("");
    } finally {
      delete commandPolicy.confirmations["light.turn_on"];
    }
  });
});

describe("setSecurityMode", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rolls back the optimistic alarm state when Home Assistant rejects the command", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    store.securityMode = "Off";
    store.securityState = "disarmed";
    expect(store.securityState).toBe("disarmed");
    vi.stubGlobal("confirm", () => true);

    await store.setSecurityMode("Home");

    expect(store.securityMode).toBe("Off");
    expect(store.securityState).toBe("disarmed");
    expect(store.lastCommandError).toBe("Home Assistant is not connected.");
  });

  it("does not change alarm state when the user cancels confirmation", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    store.securityMode = "Away";
    store.securityState = "armed_away";
    vi.stubGlobal("confirm", () => false);

    await store.setSecurityMode("Off");

    expect(store.securityMode).toBe("Away");
    expect(store.securityState).toBe("armed_away");
    expect(store.lastCommandError).toBe("");
  });

  it("exposes a pending state until Home Assistant confirms the alarm command", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("confirm", () => true);
    saveConfig({ url: "https://ha.example", token: "token" });
    let finishRequest;
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise((resolve) => {
          finishRequest = () => resolve(new Response("[]", { status: 200 }));
        }),
    );

    const command = store.setSecurityMode("Home");
    expect(store.pendingCommand).toBe("Home");
    finishRequest();
    await command;

    expect(store.pendingCommand).toBe("");
    expect(store.securityMode).toBe("Home");
    expect(store.lastCommandError).toBe("");
  });
});

describe("activateScene", () => {
  it("selects scene chips locally", () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    store.activateScene("some-chip-id");
    expect(store.scene).toBe("some-chip-id");
  });

  it("rolls back a YAML-defined script chip when Home Assistant is offline", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    await store.activateScene("scene_home");
    expect(store.runningScenes.scene_home).toBe(false);
    expect(store.lastCommandError).toBe("Home Assistant is not connected.");
  });
});

/* Live push routing + versioned rollback. HA is configured against a stubbed
   fetch so any REST fallback would be observable. */
describe("live push routing", () => {
  let store;
  beforeEach(() => {
    setActivePinia(createPinia());
    store = useDashboardStore();
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    saveConfig({ url: "https://ha.example", token: "token" });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("updates outdoor temperature independently and clears invalid readings", async () => {
    const entity = homeRuntime.outdoorTemperature.entity;
    const indoor = store.currentTemp;
    await store.fetchOutdoorTemp({
      [entity]: { state: "-1.2", attributes: { unit_of_measurement: "°C" } },
    });
    expect(store.outdoorTemp).toEqual({ value: -1.2, unit: "°C" });

    store.applyStateChange(entity, { state: "0", attributes: { unit_of_measurement: "°C" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.outdoorTemp).toEqual({ value: 0, unit: "°C" });
    expect(store.currentTemp).toBe(indoor);

    for (const state of ["unknown", "unavailable", " ", null]) {
      await store.fetchOutdoorTemp({ [entity]: { state } });
      expect(store.outdoorTemp).toBeNull();
    }
  });

  it("updates every element backed by the pushed entity", async () => {
    const { homeRuntime } = await import("../data/homeSpec.js");
    const entity = homeRuntime.currentTemperature.entity;
    const stat = store.stats.find((item) => item.entity === entity);
    expect(stat).toBeDefined();

    store.applyStateChange(entity, { entity_id: entity, state: "19.4", attributes: {} });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(store.currentTemp).toBe(19);
    expect(stat.value).toBe(19.4);
  });

  it("re-evaluates a zone from known sensor states and coalesces timeline refreshes", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetchMock);
    const fetchActivity = vi.spyOn(store, "fetchActivity").mockImplementation(() => {});
    const zone = store.zones.find((item) => item.sensors.length);
    const active = zone.activeStates[0];
    const sensor = zone.sensors[0];

    store.refreshZones(Object.fromEntries(zone.sensors.map((s) => [s, { state: "off" }])));
    await vi.advanceTimersByTimeAsync(0);
    expect(zone.open).toBe(false);

    store.applyStateChange(sensor, { entity_id: sensor, state: active });
    store.applyStateChange(sensor, { entity_id: sensor, state: "off" });
    store.applyStateChange(sensor, { entity_id: sensor, state: active });
    await vi.advanceTimersByTimeAsync(0);

    expect(zone.open).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchActivity).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchActivity).toHaveBeenCalledTimes(1);
  });

  it("shows a zone push at once even while a sibling sensor is still unknown", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    const zone = store.zones.find((item) => item.sensors.length > 1);
    expect(zone).toBeDefined();
    const [sensor] = zone.sensors;
    zone.open = false;

    store.applyStateChange(sensor, { entity_id: sensor, state: zone.activeStates[0] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(zone.open).toBe(true);
  });

  it("ignores a poll result older than a push already applied", async () => {
    const zone = store.zones.find((item) => item.sensors.length > 1);
    const [sensor, sibling] = zone.sensors;
    const siblings = Object.fromEntries(zone.sensors.map((s) => [s, { state: "off" }]));
    store.refreshZones(siblings);
    await new Promise((resolve) => setTimeout(resolve, 0));

    store.applyStateChange(sensor, {
      entity_id: sensor,
      state: zone.activeStates[0],
      last_updated: "2026-01-01T10:00:05+00:00",
    });
    // a poll that started before the push lands afterwards
    store.refreshZones({
      ...siblings,
      [sensor]: { state: "off", last_updated: "2026-01-01T10:00:00+00:00" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // the stale poll result must not have replaced the cached push
    store.applyStateChange(sibling, {
      entity_id: sibling,
      state: "off",
      last_updated: "2026-01-01T10:00:06+00:00",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(zone.open).toBe(true);
  });

  it("clears media artwork when the player reports none, keeps it for other pushes", async () => {
    const { homeRuntime } = await import("../data/homeSpec.js");
    const entity = homeRuntime.mediaPlayer.art.entity;
    store.mediaArt = "https://img.example/cover.jpg";
    store.mediaTitle = "A song";

    await store.fetchMedia({ "sensor.unrelated": { state: "1", attributes: {} } });
    expect(store.mediaArt).toBe("https://img.example/cover.jpg");

    await store.fetchMedia({ [entity]: { entity_id: entity, state: "idle", attributes: {} } });
    expect(store.mediaArt).toBe("");
    expect(store.mediaTitle).toBe("Nothing playing");
  });

  it("does not fire duplicate alerts when two sensors in one zone push in the same batch", async () => {
    const alerts = await import("../services/alerts.js");
    const alertSpy = vi.spyOn(alerts, "securityAlert").mockImplementation(() => {});
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify({ enabled: true, alarm: true, zones: {} }),
      setItem: () => {},
      removeItem: () => {},
    });
    const zone = store.zones.find((item) => item.sensors.length > 1);
    const [first, second] = zone.sensors;
    zone.open = false;
    store.securityState = "armed_away";
    store.refreshZones(Object.fromEntries(zone.sensors.map((s) => [s, { state: "off" }])));
    await new Promise((resolve) => setTimeout(resolve, 0));

    store.applyStateChange(first, { entity_id: first, state: zone.activeStates[0] });
    store.applyStateChange(second, { entity_id: second, state: zone.activeStates[0] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(zone.open).toBe(true);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });
});

describe("Unraid live updates", () => {
  it("routes pushes to the stat tiles and the raw page state", async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const stat = store.unraidStats[0];
    const { entity } = unraidDisks[0];
    store.applyStateChange(stat.entity, { state: "37.5", attributes: {} });
    store.applyStateChange(entity, { state: "41", attributes: {} });
    await vi.waitFor(() => {
      expect(stat.value).toBe(37.5);
      expect(store.unraidStates[entity].state).toBe("41");
    });
  });
});

describe("versioned rollback", () => {
  let store;
  let responders;
  beforeEach(() => {
    setActivePinia(createPinia());
    store = useDashboardStore();
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("confirm", () => true);
    saveConfig({ url: "https://ha.example", token: "token" });
    responders = [];
    vi.stubGlobal(
      "fetch",
      () => new Promise((resolve, reject) => responders.push({ resolve, reject })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a newer alarm mode when an older command fails", async () => {
    store.securityMode = "Off";
    store.securityState = "disarmed";

    const first = store.setSecurityMode("Home");
    const second = store.setSecurityMode("Away");
    responders[1].resolve(new Response("[]", { status: 200 }));
    await second;
    responders[0].reject(new Error("boom"));
    await first;

    expect(store.securityMode).toBe("Away");
    expect(store.lastCommandError).toBe("");
    expect(store.pendingCommand).toBe("");
  });

  it("re-reads the real alarm state when a stale optimistic mode would remain", async () => {
    store.securityMode = "Off";
    store.securityState = "disarmed";
    const answers = [true, false];
    vi.stubGlobal("confirm", () => answers.shift());

    const first = store.setSecurityMode("Home"); // confirmed, in flight
    await store.setSecurityMode("Away"); // cancelled while Home is in flight
    expect(store.securityMode).toBe("Home"); // Home is genuinely pending

    responders[0].reject(new Error("boom"));
    await first;
    // nothing is in flight now, so the store asks HA what the alarm really is
    await vi.waitFor(() => expect(responders).toHaveLength(2));
    responders[1].resolve(
      new Response(JSON.stringify({ entity_id: "alarm", state: "disarmed", attributes: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await vi.waitFor(() => expect(store.securityMode).toBe("Off"));
    expect(store.securityState).toBe("disarmed");
  });

  it("keeps a newer script chip intent when an older command fails", async () => {
    store.runningScenes.scene_home = false;

    const first = store.activateScene("scene_home"); // run
    store.activateScene("scene_home"); // stop
    const third = store.activateScene("scene_home"); // run again
    responders[2].resolve(new Response("[]", { status: 200 }));
    await third;
    responders[0].reject(new Error("boom"));
    await first;

    expect(store.runningScenes.scene_home).toBe(true);
    expect(store.lastCommandError).toBe("");
  });

  // The door tiles as plain event stats, the other kind a stat_* element can be.
  function useEventDoorStats() {
    const entities = {
      stat_front_door_person: "event.front_door_object_detected",
      stat_back_door_person: "event.kitchen_back_garden_object_detected",
    };
    return Object.entries(entities).map(([id, entity]) =>
      Object.assign(
        store.stats.find((stat) => stat.id === id),
        { domain: "event", entity, fallbackEntity: null },
      ),
    );
  }

  it("tracks only matching event_type timestamps on event stat tiles", async () => {
    const [stat] = useEventDoorStats();
    const firstPerson = "2026-12-23T08:00:00.000Z";
    const newerVehicle = "2026-12-23T09:00:00.000Z";
    const olderPerson = "2026-12-23T07:00:00.000Z";
    const newerPerson = "2026-12-23T09:30:00.000Z";

    store.applyStateChange(stat.entity, {
      entity_id: stat.entity,
      state: firstPerson,
      attributes: { event_type: "person" },
    });
    await vi.waitFor(() => expect(stat.value).toBe(Date.parse(firstPerson)));

    // non-matching event type must not overwrite the last person detection
    store.applyStateChange(stat.entity, {
      entity_id: stat.entity,
      state: newerVehicle,
      attributes: { event_type: "vehicle" },
    });
    // older matching event or unavailable state must not move it backwards
    store.applyStateChange(stat.entity, {
      entity_id: stat.entity,
      state: olderPerson,
      attributes: { event_type: "person" },
    });
    store.applyStateChange(stat.entity, {
      entity_id: stat.entity,
      state: "unavailable",
      attributes: { event_type: "person" },
    });
    expect(stat.value).toBe(Date.parse(firstPerson));

    store.applyStateChange(stat.entity, {
      entity_id: stat.entity,
      state: newerPerson,
      attributes: { event_type: "person" },
    });
    await vi.waitFor(() => expect(stat.value).toBe(Date.parse(newerPerson)));
  });

  it("back-fills event stat timestamps from attribute-bearing history", async () => {
    const [front, back] = useEventDoorStats();
    const personAt = "2026-12-23T08:15:00.000Z";
    const vehicleAt = "2026-12-23T09:10:00.000Z";
    const calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        calls.push(url);
        if (url.includes("no_attributes")) {
          return new Response("[]", { status: 200 });
        }
        return new Response(
          JSON.stringify([
            [
              {
                entity_id: front.entity,
                state: personAt,
                attributes: { event_type: "person" },
                last_changed: personAt,
              },
              {
                entity_id: front.entity,
                state: vehicleAt,
                attributes: { event_type: "vehicle" },
                last_changed: vehicleAt,
              },
            ],
            [
              {
                entity_id: back.entity,
                state: "unknown",
                attributes: {},
                last_changed: vehicleAt,
              },
            ],
          ]),
          { status: 200 },
        );
      }),
    );

    await store.refreshStatsHistory();

    expect(calls).toHaveLength(2);
    expect(calls.find((u) => u.includes("no_attributes"))).toContain(
      "sensor.downstairs_cupboard_internet_health_speed_test_download",
    );
    const eventUrl = calls.find((u) => !u.includes("no_attributes"));
    expect(eventUrl).toContain(front.entity);
    expect(eventUrl).toContain(back.entity);
    expect(eventUrl).not.toContain("minimal_response");
    expect(front.value).toBe(Date.parse(personAt));
    expect(back.value).toBeNull();
  });

  it("finds the latest event across the whole multi-day history window", async () => {
    const [front] = useEventDoorStats();
    const dayMs = 24 * 3600 * 1000;
    const now = Date.now();
    const points = [now - 6.5 * dayMs, now - 0.75 * dayMs].map((ts) => ({
      entity_id: front.entity,
      state: new Date(ts).toISOString(),
      attributes: { event_type: "person" },
      last_changed: new Date(ts).toISOString(),
    }));
    // Like Home Assistant: without end_time only one day from the start is returned.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) => {
        const url = new URL(input);
        if (url.searchParams.has("no_attributes")) return new Response("[]", { status: 200 });
        const start = Date.parse(decodeURIComponent(url.pathname.split("/").pop()));
        const endTime = url.searchParams.get("end_time");
        const end = endTime ? Date.parse(endTime) : start + dayMs;
        const series = points.filter((point) => {
          const ts = Date.parse(point.state);
          return ts >= start && ts <= end;
        });
        return new Response(JSON.stringify([series]), { status: 200 });
      }),
    );

    await store.refreshStatsHistory();

    expect(front.value).toBe(Date.parse(points[1].state));
  });

  it("tracks a person sensor live without mistaking a restart for a sighting", async () => {
    const stat = store.stats.find((item) => item.id === "stat_front_door_person");
    expect(stat.domain).toBe("binary_sensor");
    const push = (state, at) =>
      store.applyStateChange(stat.entity, {
        entity_id: stat.entity,
        state,
        attributes: {},
        last_changed: at,
      });
    const arrived = "2026-12-23T08:00:00.000Z";
    const left = "2026-12-23T08:10:00.000Z";

    push("off", "2026-12-23T07:00:00.000Z"); // first state after a reload
    await Promise.resolve();
    expect(stat.value).toBeNull();

    push("on", arrived);
    await vi.waitFor(() => expect(stat.active).toBe(true));
    expect(stat.value).toBe(Date.parse(arrived));

    push("off", left);
    await vi.waitFor(() => expect(stat.active).toBe(false));
    expect(stat.value).toBe(Date.parse(left));

    push("unavailable", "2026-12-23T09:00:00.000Z");
    push("off", "2026-12-23T09:01:00.000Z");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stat.value).toBe(Date.parse(left));
  });

  it("reads person sensor history and uses the fallback event only until it has a sighting", async () => {
    const front = store.stats.find((item) => item.id === "stat_front_door_person");
    const back = store.stats.find((item) => item.id === "stat_back_door_person");
    const left = "2026-12-23T08:10:00.000Z";
    const olderEvent = "2026-12-22T18:48:38.973Z";
    const eventQueries = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) => {
        const filter = new URL(input).searchParams.get("filter_entity_id");
        let body = [];
        if (filter.includes(front.entity)) {
          body = [
            [
              { entity_id: front.entity, state: "off", last_changed: "2026-12-23T07:00:00.000Z" },
              { state: "on", last_changed: "2026-12-23T08:00:00.000Z" },
              { state: "off", last_changed: left },
              { state: "unavailable", last_changed: "2026-12-23T09:00:00.000Z" },
              { state: "off", last_changed: "2026-12-23T09:01:00.000Z" },
            ],
            [{ entity_id: back.entity, state: "off", last_changed: "2026-12-23T07:00:00.000Z" }],
          ];
        } else if (filter.startsWith("event.")) {
          eventQueries.push(filter);
          body = [
            [
              {
                entity_id: back.fallbackEntity,
                state: olderEvent,
                attributes: { event_type: "person" },
              },
              {
                entity_id: back.fallbackEntity,
                state: "2026-12-22T18:48:38.974Z",
                attributes: { event_type: "clip" },
              },
            ],
          ];
        }
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );

    await store.refreshStatsHistory();
    expect(front.value).toBe(Date.parse(left));
    expect(back.value).toBe(Date.parse(olderEvent));

    await store.refreshStatsHistory();
    expect(eventQueries).toEqual([back.fallbackEntity]); // back only, and only once
  });
});
