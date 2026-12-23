import { describe, expect, it } from "vite-plus/test";
import homeSpec from "../../home-assistant/home.yaml";
import hubsSpec from "../../home-assistant/hubs.yaml";
import profileSpec from "../../home-assistant/profile.yaml";
import roomDetailSpec from "../../home-assistant/room-detail.yaml";
import roomsSpec from "../../home-assistant/rooms.yaml";
import securitySpec from "../../home-assistant/security.yaml";
import unraidSpec from "../../home-assistant/unraid.yaml";
import { validateHomeAssistantSpec } from "./validateHomeAssistantSpec.js";

const currentSpecs = [
  ["home.yaml", homeSpec],
  ["rooms.yaml", roomsSpec],
  ["room-detail.yaml", roomDetailSpec],
  ["security.yaml", securitySpec],
  ["profile.yaml", profileSpec],
  ["hubs.yaml", hubsSpec],
  ["unraid.yaml", unraidSpec],
];

function expectInvalid(filename, spec, path) {
  expect(() => validateHomeAssistantSpec(spec, filename)).toThrow(
    expect.objectContaining({ message: expect.stringContaining(`${filename}: ${path}`) }),
  );
}

describe("Home Assistant YAML validation", () => {
  it("accepts every current dashboard YAML spec", () => {
    for (const [filename, spec] of currentSpecs) {
      expect(() => validateHomeAssistantSpec(spec, filename)).not.toThrow();
    }
  });

  it.each([
    ["home.yaml", { elements: [{ id: "same" }, { id: "same" }] }, "elements[1].id"],
    ["home.yaml", { chips: [{ id: "same" }, { id: "same" }] }, "chips[1].id"],
    ["rooms.yaml", { rooms: [{ id: "same" }, { id: "same" }] }, "rooms[1].id"],
  ])("rejects duplicate IDs in %s at the duplicate path", (filename, spec, path) => {
    expectInvalid(filename, spec, path);
  });

  it("rejects Unraid elements the page could not render", () => {
    const sensor = "sensor.tower";
    expectInvalid(
      "unraid.yaml",
      { elements: [{ id: "disk_app", name: "App", entity: "switch.tower" }] },
      "elements[0].entity",
    );
    expectInvalid(
      "unraid.yaml",
      { elements: [{ id: "stat_cpu", domain: "switch", entity: sensor }] },
      "elements[0].domain",
    );
  });

  it("rejects malformed IDs, entity IDs, and fully-qualified services", () => {
    expectInvalid("home.yaml", { elements: [{ id: "Bad ID" }] }, "elements[0].id");
    expectInvalid("home.yaml", { elements: [{ id: { toString: null } }] }, "elements[0].id");
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "valid_id", entity: "light/nope" }] },
      "elements[0].entity",
    );
    expectInvalid(
      "profile.yaml",
      {
        automation_policy: {
          max_entities: 250,
          allowed_modes: ["single"],
          allowed_triggers: ["state"],
          allowed_conditions: ["state"],
          allowed_domains: ["light"],
          allowed_services: ["turn_on"],
          dangerous_services: [],
        },
      },
      "automation_policy.allowed_services[0]",
    );
  });

  it("requires room-detail warmth kelvin and mood scene lists", () => {
    const withElement = (id, patch) => ({
      ...roomDetailSpec,
      elements: roomDetailSpec.elements.map((element) =>
        element.id === id ? { ...element, ...patch } : element,
      ),
    });
    const moodIndex = roomDetailSpec.elements.findIndex(({ id }) => id === "room_active_mood");
    const warmthIndex = roomDetailSpec.elements.findIndex(({ id }) => id === "room_color_warmth");
    expectInvalid(
      "room-detail.yaml",
      withElement("room_active_mood", { scenes: { relax: ["Relax"] } }),
      `elements[${moodIndex}].scenes.focus`,
    );
    expectInvalid(
      "room-detail.yaml",
      withElement("room_color_warmth", { kelvin: { Warm: 2700, Neutral: "4000", Cool: 5500 } }),
      `elements[${warmthIndex}].kelvin.Neutral`,
    );
  });

  it("requires stat_* elements to be valid sensor or event stats", () => {
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "stat_bad", domain: "light", entity: "light.nope" }] },
      "elements[0].domain",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "stat_bad", domain: "sensor", entity: "light.nope" }] },
      "elements[0].entity",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "stat_bad", domain: "event", entity: "sensor.nope" }] },
      "elements[0].entity",
    );
    expectInvalid(
      "home.yaml",
      {
        elements: [{ id: "stat_bad", domain: "sensor", entity: "sensor.ok", event_type: "person" }],
      },
      "elements[0].event_type",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "stat_bad", domain: "event", entity: "event.ok", event_type: " " }] },
      "elements[0].event_type",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "stat_bad", domain: "sensor", entity: "sensor.ok", decimals: -1 }] },
      "elements[0].decimals",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "stat_bad", domain: "sensor", entity: "sensor.ok", history_hours: 0 }] },
      "elements[0].history_hours",
    );
    expectInvalid(
      "home.yaml",
      {
        elements: [
          {
            id: "stat_bad",
            domain: "binary_sensor",
            entity: "binary_sensor.ok",
            fallback_entity: "sensor.nope",
          },
        ],
      },
      "elements[0].fallback_entity",
    );
    expectInvalid(
      "home.yaml",
      {
        elements: [
          {
            id: "stat_bad",
            domain: "event",
            entity: "event.ok",
            fallback_entity: "event.other",
          },
        ],
      },
      "elements[0].fallback_entity",
    );
    expect(() =>
      validateHomeAssistantSpec(
        {
          elements: [
            {
              id: "stat_ok",
              domain: "event",
              entity: "event.front_door_object_detected",
              event_type: "person",
              history_hours: 168,
            },
          ],
        },
        "home.yaml",
      ),
    ).not.toThrow();
  });

  it("requires coherent numeric min, max, and step constraints", () => {
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "temperature", min: 25, max: 15, step: 0.5 }] },
      "elements[0].min",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "temperature", min: 15, max: 25, step: 0 }] },
      "elements[0].step",
    );
    expectInvalid(
      "home.yaml",
      { elements: [{ id: "temperature", min: 15, max: 25, step: 3 }] },
      "elements[0].step",
    );
  });

  it("allows only supported hub protocols and credential storage", () => {
    expectInvalid(
      "hubs.yaml",
      { connection: { allowed_protocols: ["ftp:"], default_credential_storage: "session" } },
      "connection.allowed_protocols[0]",
    );
    expectInvalid(
      "hubs.yaml",
      { connection: { allowed_protocols: ["https:"], default_credential_storage: "cookie" } },
      "connection.default_credential_storage",
    );
  });

  it("requires nonempty, internally consistent automation allowlists", () => {
    const policy = {
      max_entities: 250,
      allowed_modes: ["single"],
      allowed_triggers: ["state"],
      allowed_conditions: ["state"],
      allowed_domains: ["light"],
      allowed_services: ["lock.unlock"],
      dangerous_services: ["lock.unlock"],
    };
    expectInvalid(
      "profile.yaml",
      { automation_policy: policy },
      "automation_policy.allowed_services[0]",
    );
    expectInvalid(
      "profile.yaml",
      { automation_policy: { ...policy, allowed_services: [] } },
      "automation_policy.allowed_services",
    );
  });

  it("requires the alarm element reference and coherent modes, services, and states", () => {
    const spec = structuredClone(securitySpec);
    spec.alarm.element = "missing_alarm";
    expectInvalid("security.yaml", spec, "alarm.element");

    const badMode = structuredClone(securitySpec);
    badMode.alarm.modes.Away.service = "unlock";
    expectInvalid("security.yaml", badMode, "alarm.modes.Away.service");

    const badState = structuredClone(securitySpec);
    badState.alarm.armed_states = ["armed_home"];
    expectInvalid("security.yaml", badState, "alarm.armed_states");

    const malformedActiveState = structuredClone(securitySpec);
    malformedActiveState.active_states[0] = "not a state";
    expectInvalid("security.yaml", malformedActiveState, "active_states[0]");
  });

  it("validates background IDs and camera action targets", () => {
    const badPrefix = structuredClone(securitySpec);
    badPrefix.background_notifications.automation_id_prefix = "Bad prefix";
    expectInvalid("security.yaml", badPrefix, "background_notifications.automation_id_prefix");

    const incompatiblePrefix = structuredClone(securitySpec);
    incompatiblePrefix.background_notifications.automation_id_prefix = "mobile-dashboard";
    expectInvalid(
      "security.yaml",
      incompatiblePrefix,
      "background_notifications.automation_id_prefix",
    );

    const unknownCamera = structuredClone(securitySpec);
    unknownCamera.camera_actions.cameras_missing = [
      { entity: "light.porch", domain: "light", name: "Porch", icon: "lightbulb" },
    ];
    expectInvalid("security.yaml", unknownCamera, "camera_actions.cameras_missing");

    const mismatchedDomain = structuredClone(securitySpec);
    mismatchedDomain.camera_actions.cameras_front_door = [
      { entity: "light.porch", domain: "lock", name: "Porch", icon: "lightbulb" },
    ];
    expectInvalid("security.yaml", mismatchedDomain, "camera_actions.cameras_front_door[0].domain");
  });

  it("requires valid room wiring", () => {
    expectInvalid(
      "rooms.yaml",
      { rooms: [{ id: "kitchen", floor: "basement", hue: 45 }] },
      "rooms[0].floor",
    );
    expectInvalid(
      "rooms.yaml",
      { rooms: [{ id: "kitchen", floor: "downstairs", hue: 361 }] },
      "rooms[0].hue",
    );
  });

  it("requires room entities to use the domain each control calls into", () => {
    const room = { id: "kitchen", floor: "downstairs", hue: 45 };
    expectInvalid(
      "rooms.yaml",
      { rooms: [{ ...room, primary_light: "switch.porch" }] },
      "rooms[0].primary_light",
    );
    expectInvalid(
      "rooms.yaml",
      { rooms: [{ ...room, secondary_lights: ["light.lamp", "switch.fan"] }] },
      "rooms[0].secondary_lights[1]",
    );
    expectInvalid(
      "rooms.yaml",
      { rooms: [{ ...room, presence_sensor: "sensor.motion" }] },
      "rooms[0].presence_sensor",
    );
  });

  it("rejects placeholder entity ids where a concrete domain is required", () => {
    const spec = structuredClone(homeSpec);
    const tile = spec.elements.findIndex(({ id }) => id.startsWith("tile_"));
    spec.elements[tile].entity = "light.<kitchen>";
    expectInvalid("home.yaml", spec, `elements[${tile}].entity`);
  });

  it("validates the command policy, per-zone active states, and camera entities", () => {
    const badLimit = structuredClone(securitySpec);
    badLimit.command_policy.audit_limit = 0;
    expectInvalid("security.yaml", badLimit, "command_policy.audit_limit");

    const badConfirmation = structuredClone(securitySpec);
    badConfirmation.command_policy.confirmations["not a service"] = "Sure?";
    expectInvalid("security.yaml", badConfirmation, "command_policy.confirmations.not a service");

    const zoneStates = structuredClone(securitySpec);
    const zone = zoneStates.elements.findIndex(({ id }) => id.startsWith("zones_"));
    zoneStates.elements[zone].active_states = "on";
    expectInvalid("security.yaml", zoneStates, `elements[${zone}].active_states`);

    const cameraDomain = structuredClone(securitySpec);
    const camera = cameraDomain.elements.findIndex(({ id }) => id.startsWith("cameras_"));
    cameraDomain.elements[camera].entity = "sensor.front_door";
    expectInvalid("security.yaml", cameraDomain, `elements[${camera}].entity`);
  });
});
