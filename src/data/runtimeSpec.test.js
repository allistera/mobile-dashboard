import { describe, expect, it } from "vite-plus/test";
import hubsSpec from "../../home-assistant/hubs.yaml";
import * as home from "./homeSpec.js";
import * as profile from "./profileSpec.js";
import * as security from "./securitySpec.js";

describe("YAML runtime configuration", () => {
  it("drives the Home Assistant entities used by the dashboard store", () => {
    expect(home.homeRuntime).toEqual({
      outdoorTemperature: {
        entity: "sensor.outdoor_temperature_temperature",
        value: "state",
        fallback: null,
      },
      currentTemperature: {
        entity: "sensor.average_indoor_temperature",
        value: "state",
        fallback: 21,
      },
      targetTemperature: {
        entity: null,
        value: "state",
        fallback: 23,
        min: 15,
        max: 25,
        step: 0.5,
      },
      climateStatus: {
        action: {
          entity: null,
          value: "attributes.hvac_action",
          fallbackValue: "state",
          fallback: "heat",
        },
      },
      mediaPlayer: {
        art: {
          entity: "media_player.living_room_apple_tv",
          value: "attributes.entity_picture",
          fallback: "",
        },
        title: {
          entity: "media_player.living_room_apple_tv",
          value: "attributes.media_title",
          fallback: "Golden Hour",
        },
        source: {
          entity: "media_player.living_room_apple_tv",
          value: "attributes.friendly_name",
          fallback: "Kitchen speakers",
        },
        state: {
          entity: "media_player.living_room_apple_tv",
          value: "state",
          fallback: "playing",
        },
      },
    });
  });

  it("builds the Quick stats tiles from the stat_* elements in home.yaml", () => {
    expect(home.homeStats).toEqual([
      {
        id: "stat_internet_speed",
        name: "Internet Speed",
        icon: "speed",
        fill: true,
        entity: "sensor.downstairs_cupboard_internet_health_speed_test_download",
        valuePath: "state",
        unit: "Mbps",
        decimals: 0,
        hours: 24,
        fallback: 118,
      },
      {
        id: "stat_average_heating",
        name: "Avg Temp",
        icon: "device_thermostat",
        fill: true,
        entity: "sensor.average_indoor_temperature",
        valuePath: "state",
        unit: "°C",
        decimals: 1,
        hours: 24,
        fallback: 19,
      },
      {
        id: "stat_disk_app_usage",
        name: "Disk Usage",
        icon: "hard_drive",
        fill: true,
        entity: "sensor.downstairs_cupboard_tower_disk_apps_usage",
        valuePath: "state",
        unit: "%",
        decimals: 0,
        hours: 24,
        fallback: 55,
      },
    ]);
  });

  it("drives alarm modes, confirmations, audit retention, and camera actions", () => {
    expect(security.securityAlarm.entity).toBe("alarm_control_panel.alarmo");
    expect(security.securityAlarm.initialMode).toBe("Away");
    expect(security.securityAlarm.initialState).toBe("armed_away");
    expect(security.securityAlarm.triggeredState).toBe("triggered");
    expect(security.securityAlarm.armedStates).toEqual([
      "armed_home",
      "armed_away",
      "armed_night",
      "pending",
      "triggered",
    ]);
    expect(security.securityAlarm.modes.Off).toEqual({
      state: "disarmed",
      service: "alarm_disarm",
      confirm: "Disarm the security system?",
    });
    expect(security.securityAlarm.modes.Away.service).toBe("alarm_arm_away");
    expect(security.commandPolicy.auditLimit).toBe(100);
    expect(security.securityActiveStates).toEqual([
      "on",
      "open",
      "unlocked",
      "detected",
      "home",
      "occupied",
    ]);
    expect(security.cameraActions.cameras_front_door).toContainEqual({
      entity: "light.downstairs_hallway_downstairs_hallway_light",
      name: "Porch Light",
      icon: "lightbulb",
      domain: "light",
    });
    expect(security.securityZones[0].activeStates).toEqual(security.securityActiveStates);
    expect(security.commandPolicy.confirmations["lock.unlock"]).toBe("Unlock Front Door?");
  });

  it("defines connection verification and credential storage in hubs.yaml", () => {
    expect(hubsSpec.connection).toEqual(
      expect.objectContaining({
        allowed_protocols: ["https:", "http:"],
        request_timeout_ms: 15000,
        expected_api_message: "API running.",
        default_credential_storage: "session",
        allow_persistent_credentials: true,
      }),
    );
  });

  it("defines an enforceable automation policy in profile.yaml", () => {
    expect(profile.automationPolicy.allowedDomains).toContain("light");
    expect(profile.automationPolicy.allowedDomains).toContain("alarm_control_panel");
    expect(profile.automationPolicy.allowedServices).toContain("light.turn_on");
    expect(profile.automationPolicy.maxEntities).toBe(250);
  });
});
