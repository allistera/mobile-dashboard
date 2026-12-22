const LABELS = {
  heating: { text: "HEATING", icon: "mode_heat" },
  heat: { text: "HEATING", icon: "mode_heat" },
  cooling: { text: "COOLING", icon: "ac_unit" },
  cool: { text: "COOLING", icon: "ac_unit" },
  idle: { text: "IDLE", icon: "thermostat" },
  off: { text: "OFF", icon: "power_settings_new" },
};

/* Label + icon for an hvac_action (or the hvac mode of a thermostat that
   reports no action); null while Home Assistant hasn't reported one. */
export function hvacLabel(action) {
  if (!action) return null;
  return LABELS[action] ?? { text: action.toUpperCase(), icon: "thermostat" };
}
