import { describe, expect, it } from "vite-plus/test";
import * as automationText from "./automationText.js";

const entities = new Set([
  "binary_sensor.back_door",
  "light.kitchen",
  "lock.front_door",
  "person.alice",
  "zone.home",
]);

const validConfig = {
  alias: "Back door light",
  description: "Turn on the kitchen light when the back door opens.",
  triggers: [{ trigger: "state", entity_id: "binary_sensor.back_door", to: "on" }],
  conditions: [],
  actions: [{ action: "light.turn_on", target: { entity_id: "light.kitchen" } }],
  mode: "single",
};

describe("automation policy validation", () => {
  it("accepts a YAML-allowlisted config that references known entities", () => {
    expect(automationText.validateAutomationConfig(validConfig, entities)).toEqual({
      config: validConfig,
      warnings: [],
    });
  });

  it("rejects services outside the YAML allowlist", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "shell_command.run", data: { command: "anything" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Service shell_command.run is not allowed by profile.yaml.",
    );
  });

  it("rejects non-string names and entity ids at the agent response boundary", () => {
    expect(() =>
      automationText.validateAutomationConfig(
        { ...validConfig, alias: { toString: null } },
        entities,
      ),
    ).toThrow("The automation needs a name.");

    expect(() =>
      automationText.validateAutomationConfig(
        {
          ...validConfig,
          actions: [{ action: "light.turn_on", target: { entity_id: { toString: null } } }],
        },
        entities,
      ),
    ).toThrow("Every automation entity id must be a string.");
  });

  it("rejects entity ids that were not in the live Home Assistant index", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "light.turn_on", target: { entity_id: "light.not_listed" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Entity light.not_listed is not available in Home Assistant.",
    );
  });

  it("rejects an invented zone entity in a zone trigger", () => {
    const config = {
      ...validConfig,
      triggers: [
        {
          trigger: "zone",
          entity_id: "person.alice",
          zone: "zone.invented",
          event: "enter",
        },
      ],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Entity zone.invented is not available in Home Assistant.",
    );
  });

  it("rejects area or device targeting that bypasses the entity allowlist", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "light.turn_on", target: { area_id: "kitchen" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Automation actions may target only allowlisted entity ids.",
    );
  });

  it("rejects floor, label, area, and device selectors in target, data, or the action", () => {
    const bypasses = [
      { action: "light.turn_on", target: { entity_id: "light.kitchen", floor_id: "upstairs" } },
      { action: "light.turn_on", target: { entity_id: "light.kitchen", label_id: "all" } },
      { action: "light.turn_on", target: { entity_id: "light.kitchen" }, data: { area_id: "x" } },
      { action: "light.turn_on", target: { entity_id: "light.kitchen" }, data: { device_id: "x" } },
      { action: "light.turn_on", target: { entity_id: "light.kitchen" }, data: { floor_id: "x" } },
      { action: "light.turn_on", target: { entity_id: "light.kitchen" }, data: { label_id: "x" } },
      { action: "light.turn_on", entity_id: "light.kitchen", floor_id: "upstairs" },
      { action: "light.turn_on", entity_id: "light.kitchen", label_id: "all" },
    ];
    for (const action of bypasses) {
      expect(() =>
        automationText.validateAutomationConfig({ ...validConfig, actions: [action] }, entities),
      ).toThrow("Automation actions may target only allowlisted entity ids.");
    }
  });

  it("rejects data_template, which HA merges into service data", () => {
    const config = {
      ...validConfig,
      actions: [
        {
          action: "lock.unlock",
          target: { entity_id: "lock.front_door" },
          data_template: { area_id: "house" },
        },
      ],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Automation actions must use data, not data_template.",
    );
  });

  it("checks data.entity_id targets against the service domain", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "lock.unlock", data: { entity_id: "light.kitchen" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Service lock.unlock cannot target light.kitchen.",
    );
  });

  it("checks data.entity_id targets against the live entity index", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "lock.unlock", data: { entity_id: "lock.anything" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Entity lock.anything is not available in Home Assistant.",
    );
  });

  it("accepts a data.entity_id target that matches the service domain", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "light.turn_on", data: { entity_id: "light.kitchen" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).not.toThrow();
  });

  it("rejects service calls without an explicit entity target", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "light.turn_off" }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Service light.turn_off must target at least one known entity.",
    );
  });

  it("rejects entity targets whose domain does not match the service", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "lock.unlock", target: { entity_id: "light.kitchen" } }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Service lock.unlock cannot target light.kitchen.",
    );
  });

  it("rejects templates when profile.yaml disables them", () => {
    const config = {
      ...validConfig,
      conditions: [{ condition: "state", entity_id: "light.kitchen", state: "{{ states('x') }}" }],
    };
    expect(() => automationText.validateAutomationConfig(config, entities)).toThrow(
      "Templates are disabled by profile.yaml.",
    );
  });

  it("warns when an allowlisted action can change physical security", () => {
    const config = {
      ...validConfig,
      actions: [{ action: "lock.unlock", target: { entity_id: "lock.front_door" } }],
    };
    expect(automationText.validateAutomationConfig(config, entities).warnings).toContain(
      "lock.unlock can change physical security.",
    );
  });
});

describe("automation section presentation", () => {
  it("includes the Then/actions section in the shared section list", () => {
    const sections = automationText.describeAutomation(validConfig, (id) => id);
    expect(automationText.automationSectionList(sections).map((section) => section.title)).toEqual([
      "When",
      "Then",
    ]);
  });

  const lightOn = { condition: "state", entity_id: "light.kitchen", state: "on" };
  const textOf = (config) => {
    const lines = ({ text, children = [] }) => [text, ...children.flatMap(lines)];
    const sections = automationText.describeAutomation({ ...validConfig, ...config }, (id) => id);
    return automationText
      .automationSectionList(sections)
      .flatMap(({ items }) => items.flatMap(lines))
      .join("\n");
  };

  it("describes a numeric trigger with both bounds as a range", () => {
    const trigger = { trigger: "numeric_state", entity_id: "sensor.temp", above: 18, below: 22 };
    expect(textOf({ triggers: [trigger] })).toContain("sensor.temp goes between 18 and 22");
  });

  it("shows the conditions of repeats and of grouped if/choose steps", () => {
    const condition = automationText.describeCondition(lightOn, (id) => id).text;
    const group = {
      condition: "or",
      conditions: [lightOn, { condition: "not", conditions: [lightOn] }],
    };
    const sequence = [{ delay: 5 }];
    const text = textOf({
      actions: [
        { repeat: { while: [lightOn], sequence } },
        { repeat: { until: [lightOn], sequence } },
        { if: [group], else: sequence },
        { choose: [{ conditions: [group], sequence }] },
      ],
    });
    expect(text).toContain(`Repeat while ${condition}:`);
    expect(text).toContain(`Repeat until ${condition}:`);
    const grouped = `If any of (${condition}; none of (${condition})):`;
    expect(text.split(grouped)).toHaveLength(3); // the if and the choose
  });

  it("renders nested automation steps through one shared renderer", () => {
    const nodes = automationText.renderAutomationSteps([
      { text: "turn on kitchen", children: [{ text: "wait 5 min" }] },
    ]);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("div");
    expect(nodes[0].children[0].children[1].children).toBe("Turn on kitchen");
  });
});

describe("shared UI text", () => {
  it("formats relative time without rounding into the next unit early", () => {
    const now = new Date("2026-07-10T12:00:00Z");
    expect(automationText.formatRelativeTime(new Date("2026-07-10T11:59:30Z"), now)).toBe(
      "just now",
    );
    expect(automationText.formatRelativeTime(new Date("2026-07-10T10:30:00Z"), now)).toBe(
      "1 hr ago",
    );
  });
});
