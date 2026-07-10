/* User-defined notification criteria for the security alerts, persisted in
   localStorage (key `notificationPrefs`, set on the Notifications settings
   screen). The store's live-push handler consults these before firing a
   securityAlert.

   Shape: { enabled, alarm, zones: { [zoneId]: "off" | "armed" | "always" } }.
   Defaults preserve the original hard-wired behaviour: everything on, each
   zone alerting only while the system is armed. */

import { backgroundNotifications, securityAlarm, securityZones } from "../data/securitySpec.js";

const STORAGE_KEY = "notificationPrefs";
const BACKGROUND_AUTOMATION_IDS_KEY = "backgroundNotificationAutomationIds";
const AUTOMATION_ID_PATTERN = /^[a-z0-9_]+$/;
const AUTOMATION_ALIAS_PREFIX = "Mobile Dashboard · ";

export const ZONE_MODES = ["off", "armed", "always"];
export const DEFAULT_ZONE_MODE = "armed";

/* Coerce anything (missing keys, unknown modes, garbage storage) into a
   valid prefs object. */
export function normalizePrefs(raw) {
  const zones = {};
  for (const [zoneId, mode] of Object.entries(raw?.zones ?? {})) {
    if (ZONE_MODES.includes(mode)) zones[zoneId] = mode;
  }
  return {
    enabled: raw?.enabled !== false,
    alarm: raw?.alarm !== false,
    zones,
    notifyService: String(raw?.notifyService ?? backgroundNotifications.notifyService).trim(),
  };
}

function disabledCondition() {
  return { condition: "template", value_template: "{{ false }}" };
}

function notifyAction(service, title, message) {
  return {
    action: service,
    data: { title, message },
  };
}

export function buildBackgroundNotificationAutomations(prefs) {
  const normalized = normalizePrefs(prefs);
  const service = normalized.notifyService;
  if (!/^notify\.[a-z0-9_]+$/.test(service)) {
    throw new Error("Enter a Home Assistant notify service such as notify.mobile_app_phone.");
  }
  const prefix = backgroundNotifications.automationIdPrefix;
  if (!AUTOMATION_ID_PATTERN.test(prefix)) {
    throw new Error("security.yaml background automation id prefix is invalid.");
  }
  const alarmConditions = normalized.enabled && normalized.alarm ? [] : [disabledCondition()];
  const automations = [
    {
      id: `${prefix}_alarm`,
      config: {
        alias: `${AUTOMATION_ALIAS_PREFIX}Alarm triggered`,
        description: "YAML-driven background alert installed by Mobile Dashboard.",
        triggers: [
          {
            trigger: "state",
            entity_id: securityAlarm.entity,
            to: securityAlarm.triggeredState,
          },
        ],
        conditions: alarmConditions,
        actions: [
          notifyAction(service, "Alarm triggered", "The security system has been triggered."),
        ],
        mode: "single",
      },
    },
  ];

  for (const zone of securityZones) {
    const automationId = `${prefix}_${zone.id}`;
    if (!AUTOMATION_ID_PATTERN.test(automationId)) {
      throw new Error(`security.yaml zone id ${zone.id} cannot be used in an automation id.`);
    }
    const mode = zoneMode(normalized, zone.id);
    const conditions =
      !normalized.enabled || mode === "off"
        ? [disabledCondition()]
        : mode === "armed"
          ? [
              {
                condition: "or",
                conditions: securityAlarm.armedStates.map((state) => ({
                  condition: "state",
                  entity_id: securityAlarm.entity,
                  state,
                })),
              },
            ]
          : [];
    automations.push({
      id: automationId,
      config: {
        alias: `${AUTOMATION_ALIAS_PREFIX}${zone.name} alerts`,
        description: "YAML-driven background alert installed by Mobile Dashboard.",
        triggers: zone.sensors.flatMap((entityId) =>
          zone.activeStates.map((state) => ({
            trigger: "state",
            entity_id: entityId,
            to: state,
          })),
        ),
        conditions,
        actions: [
          notifyAction(service, `${zone.name} ${zone.statOn.toLowerCase()}`, "Zone activity."),
        ],
        mode: "single",
      },
    });
  }
  return automations;
}

export function planBackgroundNotificationSync(prefs, installedIds = []) {
  const automations = buildBackgroundNotificationAutomations(prefs);
  const nextIds = new Set(automations.map((automation) => automation.id));
  const staleIds = installedIds.filter((id) => AUTOMATION_ID_PATTERN.test(id) && !nextIds.has(id));
  return { automations, staleIds };
}

export function discoverBackgroundNotificationAutomationIds(states) {
  return Object.values(states ?? {})
    .filter(
      (state) =>
        state?.entity_id?.startsWith("automation.") &&
        String(state.attributes?.friendly_name ?? "").startsWith(AUTOMATION_ALIAS_PREFIX) &&
        AUTOMATION_ID_PATTERN.test(state.attributes?.id ?? ""),
    )
    .map((state) => state.attributes.id);
}

export function getBackgroundNotificationAutomationIds() {
  try {
    const ids = JSON.parse(localStorage.getItem(BACKGROUND_AUTOMATION_IDS_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => AUTOMATION_ID_PATTERN.test(id)) : [];
  } catch {
    return [];
  }
}

export function saveBackgroundNotificationAutomationIds(ids) {
  try {
    localStorage.setItem(
      BACKGROUND_AUTOMATION_IDS_KEY,
      JSON.stringify([...new Set(ids.filter((id) => AUTOMATION_ID_PATTERN.test(id)))]),
    );
  } catch {
    // Best-effort bookkeeping; installed automations continue to work.
  }
}

export function getPrefs() {
  try {
    return normalizePrefs(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
  } catch {
    return normalizePrefs({});
  }
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizePrefs(prefs)));
  } catch {
    // storage full / unavailable — settings just don't persist
  }
}

export function zoneMode(prefs, zoneId) {
  return prefs.zones[zoneId] ?? DEFAULT_ZONE_MODE;
}

export function shouldNotifyAlarm(prefs) {
  return prefs.enabled && prefs.alarm;
}

export function shouldNotifyZone(prefs, zoneId, armed) {
  if (!prefs.enabled) return false;
  const mode = zoneMode(prefs, zoneId);
  return mode === "always" || (mode === "armed" && armed);
}
