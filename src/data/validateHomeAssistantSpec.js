const ID_PATTERN = /^[a-z][a-z0-9_-]*$/;
const DOMAIN_PATTERN = /^[a-z][a-z0-9_]*$/;
const ENTITY_ID_PATTERN = /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/;
const SERVICE_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const STATE_PATTERN = /^[a-z][a-z0-9_]*$/;
const AUTOMATION_ID_PATTERN = /^[a-z][a-z0-9_]*$/;

function fail(filename, path, message) {
  throw new Error(`${filename}: ${path} ${message}`);
}

function isObject(value) {
  if (value == null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isString(value) {
  try {
    String.prototype.valueOf.call(value);
    return true;
  } catch {
    return false;
  }
}

function requireNonemptyString(value, filename, path) {
  if (!isString(value) || value.trim() === "") {
    fail(filename, path, "must be a nonempty string");
  }
}

function validateId(value, filename, path) {
  if (!isString(value) || !ID_PATTERN.test(value)) {
    fail(filename, path, "must start with a lowercase letter and contain only a-z, 0-9, _ or -");
  }
}

function validateUniqueIds(items, filename, path) {
  if (items === undefined) return;
  if (!Array.isArray(items)) fail(filename, path, "must be an array");

  const seen = new Set();
  items.forEach((item, index) => {
    if (!isObject(item)) fail(filename, `${path}[${index}]`, "must be an object");
    validateId(item.id, filename, `${path}[${index}].id`);
    if (seen.has(item.id))
      fail(filename, `${path}[${index}].id`, `duplicates ${JSON.stringify(item.id)}`);
    seen.add(item.id);
  });
}

function isDocumentationReference(value) {
  return value.startsWith("/api/") || (value.includes("<") && value.includes(">"));
}

function validateEntityId(value, filename, path, expectedDomain) {
  if (!isString(value) || value.trim() === "") {
    fail(filename, path, "must be a nonempty Home Assistant entity_id");
  }
  // Documentation placeholders ("<room's primary_light>", "/api/...") are only
  // allowed where no concrete domain is required; data-driven elements that
  // the app calls into must name a real entity.
  if (!expectedDomain && isDocumentationReference(value)) return;
  if (!ENTITY_ID_PATTERN.test(value))
    fail(filename, path, "must be a valid domain.object_id entity_id");
  if (expectedDomain && value.split(".", 1)[0] !== expectedDomain) {
    fail(filename, path, `must reference the ${expectedDomain} domain`);
  }
}

function validateEntityReferences(value, filename, path = "") {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => validateEntityReferences(entry, filename, `${path}[${index}]`));
    return;
  }
  if (!isObject(value)) return;

  const entityFields = new Set([
    "entity",
    "primary_light",
    "temp_sensor",
    "media_player",
    "climate",
    "presence_sensor",
  ]);
  for (const [key, entry] of Object.entries(value)) {
    const entryPath = path ? `${path}.${key}` : key;
    if (entityFields.has(key)) validateEntityId(entry, filename, entryPath);
    else if (key === "entities" || key === "secondary_lights") {
      if (!Array.isArray(entry) || entry.length === 0)
        fail(filename, entryPath, "must be a nonempty array");
      entry.forEach((entity, index) =>
        validateEntityId(entity, filename, `${entryPath}[${index}]`),
      );
    } else {
      validateEntityReferences(entry, filename, entryPath);
    }
  }
}

function validateNumericRanges(value, filename, path = "") {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => validateNumericRanges(entry, filename, `${path}[${index}]`));
    return;
  }
  if (!isObject(value)) return;

  const hasRange = ["min", "max", "step"].some((key) => key in value);
  if (hasRange) {
    for (const key of ["min", "max", "step"]) {
      if (!Number.isFinite(value[key])) {
        fail(
          filename,
          path ? `${path}.${key}` : key,
          "must be a finite number when a numeric range is declared",
        );
      }
    }
    if (value.min >= value.max) fail(filename, `${path}.min`, "must be less than max");
    if (value.step <= 0) fail(filename, `${path}.step`, "must be greater than zero");
    const steps = (value.max - value.min) / value.step;
    if (Math.abs(steps - Math.round(steps)) > 1e-9) {
      fail(filename, `${path}.step`, "must divide the min-to-max range evenly");
    }
  }

  for (const [key, entry] of Object.entries(value)) {
    validateNumericRanges(entry, filename, path ? `${path}.${key}` : key);
  }
}

function validateHubs(spec, filename) {
  const connection = spec.connection;
  if (!isObject(connection)) fail(filename, "connection", "must be an object");

  const protocols = connection.allowed_protocols;
  if (!Array.isArray(protocols) || protocols.length === 0) {
    fail(filename, "connection.allowed_protocols", "must be a nonempty array");
  }
  protocols.forEach((protocol, index) => {
    if (!new Set(["https:", "http:"]).has(protocol)) {
      fail(filename, `connection.allowed_protocols[${index}]`, "must be https: or http:");
    }
  });
  if (!new Set(["session", "persistent"]).has(connection.default_credential_storage)) {
    fail(filename, "connection.default_credential_storage", "must be session or persistent");
  }
  if (!Number.isInteger(connection.request_timeout_ms) || connection.request_timeout_ms <= 0) {
    fail(filename, "connection.request_timeout_ms", "must be a positive integer");
  }
  requireNonemptyString(
    connection.expected_api_message,
    filename,
    "connection.expected_api_message",
  );
}

function requireUniqueNonemptyList(policy, key, filename, { allowEmpty = false } = {}) {
  const path = `automation_policy.${key}`;
  const values = policy[key];
  if (!Array.isArray(values) || (!allowEmpty && values.length === 0)) {
    fail(filename, path, allowEmpty ? "must be an array" : "must be a nonempty array");
  }
  const seen = new Set();
  values.forEach((value, index) => {
    requireNonemptyString(value, filename, `${path}[${index}]`);
    if (seen.has(value)) fail(filename, `${path}[${index}]`, `duplicates ${JSON.stringify(value)}`);
    seen.add(value);
  });
  return values;
}

function validateAutomationPolicy(spec, filename) {
  const policy = spec.automation_policy;
  if (!isObject(policy)) fail(filename, "automation_policy", "must be an object");

  if (!Number.isInteger(policy.max_entities) || policy.max_entities <= 0) {
    fail(filename, "automation_policy.max_entities", "must be a positive integer");
  }
  const allowedModes = requireUniqueNonemptyList(policy, "allowed_modes", filename);
  const allowedTriggers = requireUniqueNonemptyList(policy, "allowed_triggers", filename);
  const allowedConditions = requireUniqueNonemptyList(policy, "allowed_conditions", filename);
  const allowedDomains = requireUniqueNonemptyList(policy, "allowed_domains", filename);
  const allowedServices = requireUniqueNonemptyList(policy, "allowed_services", filename);
  const dangerousServices = requireUniqueNonemptyList(policy, "dangerous_services", filename, {
    allowEmpty: true,
  });

  allowedModes.forEach((mode, index) => {
    if (!new Set(["single", "restart", "queued", "parallel"]).has(mode)) {
      fail(
        filename,
        `automation_policy.allowed_modes[${index}]`,
        "is not a supported automation mode",
      );
    }
  });
  for (const [key, values] of [
    ["allowed_triggers", allowedTriggers],
    ["allowed_conditions", allowedConditions],
  ]) {
    values.forEach((value, index) => {
      if (!STATE_PATTERN.test(value))
        fail(filename, `automation_policy.${key}[${index}]`, "is invalid");
    });
  }
  allowedDomains.forEach((domain, index) => {
    if (!DOMAIN_PATTERN.test(domain))
      fail(filename, `automation_policy.allowed_domains[${index}]`, "is invalid");
  });
  allowedServices.forEach((service, index) => {
    if (!SERVICE_PATTERN.test(service)) {
      fail(
        filename,
        `automation_policy.allowed_services[${index}]`,
        "must be a domain.service name",
      );
    }
    if (!allowedDomains.includes(service.split(".", 1)[0])) {
      fail(
        filename,
        `automation_policy.allowed_services[${index}]`,
        "uses a domain outside allowed_domains",
      );
    }
  });
  dangerousServices.forEach((service, index) => {
    if (!allowedServices.includes(service)) {
      fail(
        filename,
        `automation_policy.dangerous_services[${index}]`,
        "must also appear in allowed_services",
      );
    }
  });
}

function validateSecurity(spec, filename) {
  const alarm = spec.alarm;
  if (!isObject(alarm)) fail(filename, "alarm", "must be an object");
  const elements = spec.elements ?? [];
  const alarmIndex = elements.findIndex((element) => element.id === alarm.element);
  if (alarmIndex < 0) fail(filename, "alarm.element", "must reference an element in elements");
  const alarmElement = elements[alarmIndex];
  if (alarmElement.domain !== "alarm_control_panel") {
    fail(
      filename,
      `elements[${alarmIndex}].domain`,
      "must be alarm_control_panel for the referenced alarm",
    );
  }
  validateEntityId(
    alarmElement.entity,
    filename,
    `elements[${alarmIndex}].entity`,
    "alarm_control_panel",
  );

  if (!isObject(alarm.modes) || Object.keys(alarm.modes).length === 0) {
    fail(filename, "alarm.modes", "must be a nonempty object");
  }
  if (!(alarm.initial_mode in alarm.modes))
    fail(filename, "alarm.initial_mode", "must name a configured mode");
  const expectedServices = {
    disarmed: "alarm_disarm",
    armed_home: "alarm_arm_home",
    armed_away: "alarm_arm_away",
    armed_night: "alarm_arm_night",
  };
  const states = new Set();
  for (const [mode, config] of Object.entries(alarm.modes)) {
    const path = `alarm.modes.${mode}`;
    if (!isObject(config)) fail(filename, path, "must be an object");
    if (!STATE_PATTERN.test(config.state ?? ""))
      fail(filename, `${path}.state`, "must be a valid state name");
    if (states.has(config.state))
      fail(filename, `${path}.state`, "must be unique across alarm modes");
    states.add(config.state);
    if (config.service !== expectedServices[config.state]) {
      fail(
        filename,
        `${path}.service`,
        `must be ${expectedServices[config.state] ?? "a supported alarm service"}`,
      );
    }
    requireNonemptyString(config.confirm, filename, `${path}.confirm`);
  }
  if (alarm.modes[alarm.initial_mode].state !== alarm.initial_state) {
    fail(filename, "alarm.initial_state", "must match the configured initial_mode state");
  }
  const armedStates = alarm.armed_states;
  if (!Array.isArray(armedStates) || armedStates.length === 0) {
    fail(filename, "alarm.armed_states", "must be a nonempty array");
  }
  const seenArmedStates = new Set();
  armedStates.forEach((state, index) => {
    if (!STATE_PATTERN.test(state)) {
      fail(filename, `alarm.armed_states[${index}]`, "must be a valid state name");
    }
    if (seenArmedStates.has(state)) {
      fail(filename, `alarm.armed_states[${index}]`, `duplicates ${JSON.stringify(state)}`);
    }
    seenArmedStates.add(state);
  });
  for (const requiredState of [
    alarm.initial_state,
    alarm.triggered_state,
    ...Object.values(alarm.modes)
      .map((mode) => mode.state)
      .filter((state) => state !== "disarmed"),
  ]) {
    if (!armedStates.includes(requiredState)) {
      fail(filename, "alarm.armed_states", `must include ${JSON.stringify(requiredState)}`);
    }
  }

  if (!Array.isArray(spec.active_states) || spec.active_states.length === 0) {
    fail(filename, "active_states", "must be a nonempty array");
  }
  const seenActiveStates = new Set();
  spec.active_states.forEach((state, index) => {
    if (!STATE_PATTERN.test(state)) {
      fail(filename, `active_states[${index}]`, "must be a valid state name");
    }
    if (seenActiveStates.has(state)) {
      fail(filename, `active_states[${index}]`, `duplicates ${JSON.stringify(state)}`);
    }
    seenActiveStates.add(state);
  });
  const policy = spec.command_policy;
  if (!isObject(policy)) fail(filename, "command_policy", "must be an object");
  if (!Number.isInteger(policy.audit_limit) || policy.audit_limit <= 0) {
    fail(filename, "command_policy.audit_limit", "must be a positive integer");
  }
  for (const [service, message] of Object.entries(policy.confirmations ?? {})) {
    const path = `command_policy.confirmations.${service}`;
    if (!SERVICE_PATTERN.test(service)) fail(filename, path, "must be a domain.service name");
    requireNonemptyString(message, filename, path);
  }

  elements.forEach((element, index) => {
    const path = `elements[${index}]`;
    if (element.id.startsWith("cameras_") && element.entity != null) {
      validateEntityId(element.entity, filename, `${path}.entity`, "camera");
    }
    if (element.id.startsWith("zones_") && "active_states" in element) {
      if (!Array.isArray(element.active_states) || element.active_states.length === 0) {
        fail(filename, `${path}.active_states`, "must be a nonempty array");
      }
      element.active_states.forEach((state, stateIndex) => {
        if (!STATE_PATTERN.test(state)) {
          fail(filename, `${path}.active_states[${stateIndex}]`, "must be a valid state name");
        }
      });
    }
  });

  const cameraIds = new Set(
    elements.filter(({ id }) => id.startsWith("cameras_")).map(({ id }) => id),
  );
  for (const [cameraId, actions] of Object.entries(spec.camera_actions ?? {})) {
    const path = `camera_actions.${cameraId}`;
    if (!cameraIds.has(cameraId)) fail(filename, path, "must target a cameras_* element");
    if (!Array.isArray(actions) || actions.length === 0)
      fail(filename, path, "must be a nonempty array");
    actions.forEach((action, index) => {
      const actionPath = `${path}[${index}]`;
      if (!new Set(["lock", "light"]).has(action.domain)) {
        fail(filename, `${actionPath}.domain`, "must be lock or light");
      }
      validateEntityId(action.entity, filename, `${actionPath}.entity`);
      if (action.entity.split(".", 1)[0] !== action.domain) {
        fail(filename, `${actionPath}.domain`, "must match the action entity domain");
      }
      requireNonemptyString(action.name, filename, `${actionPath}.name`);
      requireNonemptyString(action.icon, filename, `${actionPath}.icon`);
    });
  }

  const background = spec.background_notifications;
  if (!isObject(background)) fail(filename, "background_notifications", "must be an object");
  if (!AUTOMATION_ID_PATTERN.test(background.automation_id_prefix ?? "")) {
    fail(
      filename,
      "background_notifications.automation_id_prefix",
      "must start with a lowercase letter and contain only a-z, 0-9 or _",
    );
  }
  if (background.notify_service !== "" && !/^notify\.[a-z0-9_]+$/.test(background.notify_service)) {
    fail(
      filename,
      "background_notifications.notify_service",
      "must be blank or a notify.* service",
    );
  }
}

const ROOM_ENTITY_DOMAINS = {
  primary_light: "light",
  temp_sensor: "sensor",
  media_player: "media_player",
  climate: "climate",
  presence_sensor: "binary_sensor",
  scene_select: "select",
};

function validateSourceList(value, filename, path) {
  if (value == null) return;
  if (!Array.isArray(value)) fail(filename, path, "must be a list of source names");
  value.forEach((name, index) => requireNonemptyString(name, filename, `${path}[${index}]`));
}

function validateRooms(spec, filename) {
  (spec.rooms ?? []).forEach((room, index) => {
    const path = `rooms[${index}]`;
    if (!new Set(["upstairs", "downstairs"]).has(room.floor)) {
      fail(filename, `${path}.floor`, "must be upstairs or downstairs");
    }
    if (!Number.isFinite(room.hue) || room.hue < 0 || room.hue > 360) {
      fail(filename, `${path}.hue`, "must be a number from 0 to 360");
    }
    for (const [field, domain] of Object.entries(ROOM_ENTITY_DOMAINS)) {
      if (room[field] != null) validateEntityId(room[field], filename, `${path}.${field}`, domain);
    }
    (room.secondary_lights ?? []).forEach((entity, lightIndex) =>
      validateEntityId(entity, filename, `${path}.secondary_lights[${lightIndex}]`, "light"),
    );
    validateSourceList(room.media_sources, filename, `${path}.media_sources`);
    const secondaryLights = room.secondary_lights ?? [];
    if (new Set(secondaryLights).size !== secondaryLights.length) {
      fail(filename, `${path}.secondary_lights`, "must not contain duplicate entities");
    }
  });
}

function validateStat(element, filename, path) {
  if (element.domain !== "sensor") {
    fail(filename, `${path}.domain`, "must be sensor for a stat_* element");
  }
  validateEntityId(element.entity, filename, `${path}.entity`, "sensor");
  if ("decimals" in element && (!Number.isInteger(element.decimals) || element.decimals < 0)) {
    fail(filename, `${path}.decimals`, "must be a non-negative integer");
  }
  if (
    "history_hours" in element &&
    (!Number.isFinite(element.history_hours) || element.history_hours <= 0)
  ) {
    fail(filename, `${path}.history_hours`, "must be a positive number");
  }
}

function validateHomeActions(spec, filename) {
  (spec.chips ?? []).forEach((chip, index) => {
    const path = `chips[${index}]`;
    if (!new Set(["scene", "script"]).has(chip.domain)) {
      fail(filename, `${path}.domain`, "must be scene or script");
    }
    validateEntityId(chip.entity, filename, `${path}.entity`, chip.domain);
  });
  (spec.elements ?? []).forEach((element, index) => {
    const path = `elements[${index}]`;
    validateSourceList(element.sources, filename, `${path}.sources`);
    if (element.id.startsWith("tile_")) {
      if (!new Set(["light", "switch"]).has(element.domain)) {
        fail(filename, `${path}.domain`, "must be light or switch for a tile_* element");
      }
      validateEntityId(element.entity, filename, `${path}.entity`, element.domain);
    } else if (element.id.startsWith("stat_")) {
      validateStat(element, filename, path);
    }
  });
}

const UNRAID_PREFIX_DOMAINS = { health_: "sensor", disk_: "sensor", service_: "switch" };

function validateUnraid(spec, filename) {
  (spec.elements ?? []).forEach((element, index) => {
    const path = `elements[${index}]`;
    if (element.id.startsWith("stat_")) validateStat(element, filename, path);
    for (const [prefix, domain] of Object.entries(UNRAID_PREFIX_DOMAINS)) {
      if (!element.id.startsWith(prefix)) continue;
      requireNonemptyString(element.name, filename, `${path}.name`);
      validateEntityId(element.entity, filename, `${path}.entity`, domain);
    }
    if (element.id.startsWith("health_")) {
      if (!Array.isArray(element.ok) || element.ok.length === 0) {
        fail(filename, `${path}.ok`, "must be a nonempty array");
      }
      // unquoted YAML numbers would never match Home Assistant's string states
      element.ok.forEach((state, i) => requireNonemptyString(state, filename, `${path}.ok[${i}]`));
    }
  });
}

const MOOD_IDS = ["relax", "focus", "movie", "bright"];
const WARMTH_OPTIONS = ["Warm", "Neutral", "Cool"];

function validateRoomDetail(spec, filename) {
  const elements = spec.elements ?? [];
  const warmthIndex = elements.findIndex(({ id }) => id === "room_color_warmth");
  const warmth = elements[warmthIndex];
  if (!isObject(warmth?.kelvin)) {
    fail(filename, `elements[${warmthIndex}].kelvin`, "must map Warm/Neutral/Cool to kelvin");
  }
  for (const option of WARMTH_OPTIONS) {
    const value = warmth.kelvin[option];
    if (!Number.isInteger(value) || value < 1000 || value > 12000) {
      fail(filename, `elements[${warmthIndex}].kelvin.${option}`, "must be a kelvin value");
    }
  }
  const moodIndex = elements.findIndex(({ id }) => id === "room_active_mood");
  const scenes = elements[moodIndex]?.scenes;
  if (!isObject(scenes)) {
    fail(filename, `elements[${moodIndex}].scenes`, "must map each mood to scene names");
  }
  for (const mood of MOOD_IDS) {
    const path = `elements[${moodIndex}].scenes.${mood}`;
    if (!Array.isArray(scenes[mood]) || scenes[mood].length === 0) {
      fail(filename, path, "must be a nonempty list of scene names");
    }
    scenes[mood].forEach((name, index) =>
      requireNonemptyString(name, filename, `${path}[${index}]`),
    );
  }
}

export function validateHomeAssistantSpec(spec, filename) {
  const displayName = String(filename).split(/[\\/]/).pop() || String(filename);
  if (!isObject(spec)) fail(displayName, "$", "must parse to an object");

  validateUniqueIds(spec.elements, displayName, "elements");
  validateUniqueIds(spec.chips, displayName, "chips");
  validateUniqueIds(spec.rooms, displayName, "rooms");
  validateEntityReferences(spec, displayName);
  validateNumericRanges(spec, displayName);

  if (displayName === "home.yaml") validateHomeActions(spec, displayName);
  if (displayName === "unraid.yaml") validateUnraid(spec, displayName);
  if (displayName === "hubs.yaml") validateHubs(spec, displayName);
  if (displayName === "profile.yaml") validateAutomationPolicy(spec, displayName);
  if (displayName === "security.yaml") validateSecurity(spec, displayName);
  if (displayName === "rooms.yaml") validateRooms(spec, displayName);
  if (displayName === "room-detail.yaml") validateRoomDetail(spec, displayName);

  return spec;
}
