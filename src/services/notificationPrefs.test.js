import { describe, expect, it } from "vite-plus/test";
import * as notificationPrefs from "./notificationPrefs.js";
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

  it("normalizes a Home Assistant notify service for background delivery", () => {
    expect(normalizePrefs({ notifyService: " notify.mobile_app_phone " }).notifyService).toBe(
      "notify.mobile_app_phone",
    );
  });
});

describe("background notification automations", () => {
  it("builds stable alarm and zone automations from YAML and user preferences", () => {
    expect(typeof notificationPrefs.buildBackgroundNotificationAutomations).toBe("function");
    const automations = notificationPrefs.buildBackgroundNotificationAutomations(
      normalizePrefs({
        notifyService: "notify.mobile_app_phone",
        zones: { zones_front_door: "armed", zones_back_door: "off" },
      }),
    );

    const alarm = automations.find((item) => item.id === "mobile_dashboard_alarm");
    expect(alarm.config.triggers).toContainEqual(
      expect.objectContaining({
        trigger: "state",
        entity_id: "alarm_control_panel.alarmo",
        to: "triggered",
      }),
    );
    expect(alarm.config.actions[0].action).toBe("notify.mobile_app_phone");

    const armedZone = automations.find((item) => item.id === "mobile_dashboard_zones_front_door");
    expect(armedZone.config.triggers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: "on" }),
        expect.objectContaining({ to: "open" }),
        expect.objectContaining({ to: "occupied" }),
      ]),
    );
    expect(armedZone.config.conditions).toContainEqual({
      condition: "or",
      conditions: [
        { condition: "state", entity_id: "alarm_control_panel.alarmo", state: "armed_home" },
        { condition: "state", entity_id: "alarm_control_panel.alarmo", state: "armed_away" },
        { condition: "state", entity_id: "alarm_control_panel.alarmo", state: "armed_night" },
        { condition: "state", entity_id: "alarm_control_panel.alarmo", state: "pending" },
        { condition: "state", entity_id: "alarm_control_panel.alarmo", state: "triggered" },
      ],
    });

    const offZone = automations.find((item) => item.id === "mobile_dashboard_zones_back_door");
    expect(offZone.config.conditions).toContainEqual({
      condition: "template",
      value_template: "{{ false }}",
    });
  });

  it("rejects an invalid notify service", () => {
    expect(() =>
      notificationPrefs.buildBackgroundNotificationAutomations(
        normalizePrefs({ notifyService: "light.turn_on" }),
      ),
    ).toThrow("Enter a Home Assistant notify service such as notify.mobile_app_phone.");
  });

  it("plans deletion of background automations no longer produced by YAML", () => {
    expect(typeof notificationPrefs.planBackgroundNotificationSync).toBe("function");
    const plan = notificationPrefs.planBackgroundNotificationSync(
      normalizePrefs({ notifyService: "notify.mobile_app_phone" }),
      ["mobile_dashboard_alarm", "mobile_dashboard_removed_zone", "../../unsafe"],
    );
    expect(plan.staleIds).toEqual(["mobile_dashboard_removed_zone"]);
    expect(plan.automations.some((item) => item.id === "mobile_dashboard_alarm")).toBe(true);
  });

  it("discovers dashboard-owned automations from live Home Assistant state", () => {
    expect(typeof notificationPrefs.discoverBackgroundNotificationAutomationIds).toBe("function");
    const ids = notificationPrefs.discoverBackgroundNotificationAutomationIds({
      "automation.old_zone": {
        entity_id: "automation.old_zone",
        attributes: {
          id: "previous_prefix_zones_old",
          friendly_name: "Mobile Dashboard · Old zone alerts",
        },
      },
      "automation.unrelated": {
        entity_id: "automation.unrelated",
        attributes: { id: "unrelated", friendly_name: "My automation" },
      },
    });
    expect(ids).toEqual(["previous_prefix_zones_old"]);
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
