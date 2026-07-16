/* The Security page's Home Assistant state-mapping spec, imported directly
   from the YAML so it is the single source of truth (no duplicated config in
   the store). See home-assistant/security.yaml. */
import securitySpec from "../../home-assistant/security.yaml";

const securityElements = Object.fromEntries(
  (securitySpec.elements ?? []).map((element) => [element.id, element]),
);

const alarmSpec = securitySpec.alarm ?? {};
const alarmElement = securityElements[alarmSpec.element];

export const securityAlarm = {
  entity: alarmElement?.entity ?? null,
  initialMode: alarmSpec.initial_mode ?? "Off",
  initialState: alarmSpec.initial_state ?? "disarmed",
  triggeredState: alarmSpec.triggered_state ?? "triggered",
  armedStates: [
    ...(alarmSpec.armed_states ?? ["armed_home", "armed_away", "armed_night", "triggered"]),
  ],
  modes: Object.fromEntries(
    Object.entries(alarmSpec.modes ?? {}).map(([mode, config]) => [
      mode,
      {
        state: config.state,
        service: config.service,
        confirm: config.confirm,
      },
    ]),
  ),
};

export const commandPolicy = {
  auditLimit: securitySpec.command_policy?.audit_limit ?? 100,
  confirmations: { ...securitySpec.command_policy?.confirmations },
};

export const securityActiveStates = [
  ...(securitySpec.active_states ?? ["on", "open", "unlocked", "detected", "home", "occupied"]),
];

export const cameraActions = Object.fromEntries(
  Object.entries(securitySpec.camera_actions ?? {}).map(([cameraId, actions]) => [
    cameraId,
    actions.map(({ entity, name, icon, domain }) => ({ entity, name, icon, domain })),
  ]),
);

export const backgroundNotifications = {
  notifyService: securitySpec.background_notifications?.notify_service ?? "",
  automationIdPrefix:
    securitySpec.background_notifications?.automation_id_prefix ?? "mobile_dashboard",
};

/* The Zones grid, built from every `zones_*` element in the YAML (in file
   order — same pattern as the home page's `tile_*` quick controls). A zone
   watches one sensor (`entity:`) or several (`entities:` list — e.g. the
   hallway's two occupancy sensors); it reads as "open" (alert/warn styling)
   while ANY of them reports an open state (on | open | unlocked). Adding a
   `zones_*` element to security.yaml is all it takes; nothing here or in the
   store is hard-coded per zone. */
/* The camera grid, built from every `cameras_*` element in the YAML (in file
   order). A camera with an `entity:` is wired live — its tile shows the
   entity_picture still and the LIVE badge while streaming/recording; without
   one the tile keeps its decorative placeholder gradient (from `hue`). */
export const securityCameras = (securitySpec.elements ?? [])
  .filter((element) => typeof element.id === "string" && element.id.startsWith("cameras_"))
  .map((element) => {
    const hue = element.hue ?? 265;
    return {
      id: element.id,
      name: element.label ?? element.id,
      entity: element.entity ?? null,
      bg:
        `background:repeating-linear-gradient(45deg,` +
        `oklch(0.34 0.012 ${hue}) 0 14px,oklch(0.3 0.014 ${hue}) 14px 28px)`,
    };
  });

export const securityZones = (securitySpec.elements ?? [])
  .filter((element) => typeof element.id === "string" && element.id.startsWith("zones_"))
  .map((element) => ({
    id: element.id,
    name: element.label ?? element.id,
    sensors: element.entities ?? (element.entity ? [element.entity] : []),
    icon: element.icon ?? "sensors",
    fill: element.fill !== false, // filled icon variant unless explicitly disabled
    separator: element.separator === true, // bold group divider above this zone
    statOn: element.statOn ?? "Open",
    statOff: element.statOff ?? "Closed",
    activeStates: [...(element.active_states ?? securityActiveStates)],
  }));
