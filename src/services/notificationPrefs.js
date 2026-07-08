/* User-defined notification criteria for the security alerts, persisted in
   localStorage (key `notificationPrefs`, set on the Notifications settings
   screen). The store's live-push handler consults these before firing a
   securityAlert.

   Shape: { enabled, alarm, zones: { [zoneId]: "off" | "armed" | "always" } }.
   Defaults preserve the original hard-wired behaviour: everything on, each
   zone alerting only while the system is armed. */

const STORAGE_KEY = "notificationPrefs";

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
  };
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
