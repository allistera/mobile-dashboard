/* The Security page's Home Assistant state-mapping spec, imported directly
   from the YAML so it is the single source of truth (no duplicated config in
   the store). See home-assistant/security.yaml. */
import securitySpec from "../../home-assistant/security.yaml";

/* The Zones grid, built from the `zones:` list in the YAML (in file order).
   Each zone card is one sensor: its state drives the icon tone + status pill
   ("open" states — on | open | unlocked — get the alert/warn styling).
   Adding a zone to security.yaml is all it takes; nothing here or in the
   store is hard-coded per zone. */
export const securityZones = (securitySpec.zones ?? []).map((zone) => ({
  id: zone.sensor ?? zone.label,
  name: zone.label ?? zone.sensor,
  sensor: zone.sensor ?? null,
  icon: zone.icon ?? "sensors",
  fill: zone.fill !== false, // filled icon variant unless explicitly disabled
  statOn: zone.statOn ?? "Open",
  statOff: zone.statOff ?? "Closed",
}));
