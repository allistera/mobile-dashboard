import { describe, expect, it } from "vite-plus/test";
import {
  normalizePrefs,
  shouldNotifyAlarm,
  shouldNotifyZone,
  zoneMode,
} from "./notificationPrefs.js";

describe("normalizePrefs", () => {
  it("defaults to everything on with zones alerting while armed", () => {
    const prefs = normalizePrefs({});
    expect(prefs.enabled).toBe(true);
    expect(prefs.alarm).toBe(true);
    expect(prefs.zones).toEqual({});
    expect(zoneMode(prefs, "zones_front_door")).toBe("armed");
  });

  it("keeps explicit settings and drops unknown zone modes", () => {
    const prefs = normalizePrefs({
      enabled: false,
      alarm: false,
      zones: { a: "always", b: "off", c: "sometimes", d: 42 },
    });
    expect(prefs.enabled).toBe(false);
    expect(prefs.alarm).toBe(false);
    expect(prefs.zones).toEqual({ a: "always", b: "off" });
  });

  it("survives garbage input", () => {
    expect(normalizePrefs(null).enabled).toBe(true);
    expect(normalizePrefs(undefined).zones).toEqual({});
  });
});

describe("shouldNotifyAlarm", () => {
  it("requires both the master switch and the alarm toggle", () => {
    expect(shouldNotifyAlarm(normalizePrefs({}))).toBe(true);
    expect(shouldNotifyAlarm(normalizePrefs({ alarm: false }))).toBe(false);
    expect(shouldNotifyAlarm(normalizePrefs({ enabled: false }))).toBe(false);
  });
});

describe("shouldNotifyZone", () => {
  const zone = "zones_front_door";

  it("default mode (armed): alerts only while the system is armed", () => {
    const prefs = normalizePrefs({});
    expect(shouldNotifyZone(prefs, zone, true)).toBe(true);
    expect(shouldNotifyZone(prefs, zone, false)).toBe(false);
  });

  it("always: alerts regardless of arming", () => {
    const prefs = normalizePrefs({ zones: { [zone]: "always" } });
    expect(shouldNotifyZone(prefs, zone, false)).toBe(true);
  });

  it("off: never alerts, even while armed", () => {
    const prefs = normalizePrefs({ zones: { [zone]: "off" } });
    expect(shouldNotifyZone(prefs, zone, true)).toBe(false);
  });

  it("master switch off silences every zone", () => {
    const prefs = normalizePrefs({ enabled: false, zones: { [zone]: "always" } });
    expect(shouldNotifyZone(prefs, zone, true)).toBe(false);
  });
});
