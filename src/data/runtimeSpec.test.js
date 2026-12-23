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
      },
      currentTemperature: {
        entity: "sensor.average_indoor_temperature",
        value: "state",
      },
      targetTemperature: {
        entity: null,
        value: "state",
        min: 15,
        max: 25,
        step: 0.5,
      },
      climateStatus: {
        action: {
          entity: null,
          value: "attributes.hvac_action",
          fallbackValue: "state",
        },
      },
      mediaPlayer: {
        art: {
          entity: "media_player.living_room_apple_tv",
          value: "attributes.entity_picture",
        },
        title: {
          entity: "media_player.living_room_apple_tv",
          value: "attributes.media_title",
        },
        source: {
          entity: "media_player.living_room_apple_tv",
          value: "attributes.friendly_name",
        },
        state: {
          entity: "media_player.living_room_apple_tv",
          value: "state",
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
        domain: "sensor",
        entity: "sensor.downstairs_cupboard_internet_health_speed_test_download",
        eventType: null,
        fallbackEntity: null,
        valuePath: "state",
        unit: "Mbps",
        decimals: 0,
        hours: 24,
      },
      {
        id: "stat_average_heating",
        name: "Avg Temp",
        icon: "device_thermostat",
        fill: true,
        domain: "sensor",
        entity: "sensor.average_indoor_temperature",
        eventType: null,
        fallbackEntity: null,
        valuePath: "state",
        unit: "°C",
        decimals: 1,
        hours: 24,
      },
      {
        id: "stat_front_door_person",
        name: "Front Door",
        icon: "door_front",
        fill: true,
        domain: "binary_sensor",
        entity: "binary_sensor.front_door_person_detected",
        eventType: "person",
        fallbackEntity: "event.front_door_object_detected",
        valuePath: "state",
        unit: "",
        decimals: 0,
        hours: 168,
      },
      {
        id: "stat_back_door_person",
        name: "Back Door",
        icon: "door_back",
        fill: true,
        domain: "binary_sensor",
        entity: "binary_sensor.back_garden_person_detected",
        eventType: "person",
        fallbackEntity: "event.kitchen_back_garden_object_detected",
        valuePath: "state",
        unit: "",
        decimals: 0,
        hours: 168,
      },
    ]);
  });

  it("drives alarm modes, confirmations, audit retention, and camera actions", () => {
    expect(security.securityAlarm.entity).toBe("alarm_control_panel.alarmo");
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
    expect(security.cameraActions).toEqual({}); // no outdoor lights or locks to control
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
