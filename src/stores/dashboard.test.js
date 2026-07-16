import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createPinia, setActivePinia } from "pinia";
import { saveConfig } from "../services/homeAssistant.js";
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
  beforeEach(() => {
    setActivePinia(createPinia());
    store = useDashboardStore();
    // the input_number helper's real config, as fetchSetTemp would apply it
    store.setTempMin = 15;
    store.setTempMax = 25;
    store.setTempStep = 0.5;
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
    const tile = store.tiles.find((item) => item.brightness);
    const previousMediaState = store.mediaState;
    const previousTile = { on: tile.on, pct: tile.pct };

    await store.toggleMediaPlayer();
    expect(store.mediaState).toBe(previousMediaState);

    await store.toggleTile(tile.id);
    expect({ on: tile.on, pct: tile.pct }).toEqual(previousTile);

    store.previewBrightness(tile.id, 60);
    await store.setBrightness(tile.id, 60);
    expect({ on: tile.on, pct: tile.pct }).toEqual(previousTile);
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
