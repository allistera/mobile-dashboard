import { beforeEach, describe, expect, it } from "vite-plus/test";
import { createPinia, setActivePinia } from "pinia";
import { useDashboardStore } from "./dashboard.js";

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
});

describe("setSecurityMode", () => {
  it("optimistically reflects the tapped segment and raw state", () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    store.setSecurityMode("Home");
    expect(store.securityMode).toBe("Home");
    expect(store.securityState).toBe("arming");
    store.setSecurityMode("Off");
    expect(store.securityState).toBe("disarmed");
  });
});

describe("activateScene", () => {
  it("selects scene chips locally", () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    store.activateScene("some-chip-id");
    expect(store.scene).toBe("some-chip-id");
  });
});
