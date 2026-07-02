/* The Security page's Home Assistant state-mapping spec, imported directly
   from the YAML so it is the single source of truth (no duplicated config in
   the store). See home-assistant/security.yaml. */
import securitySpec from "../../home-assistant/security.yaml";

/* The Zones grid, built from every `zones_*` element in the YAML (in file
   order — same pattern as the home page's `tile_*` quick controls). Each zone
   card is one sensor: its state drives the icon tone + status pill ("open"
   states — on | open | unlocked — get the alert/warn styling). Adding a
   `zones_*` element to security.yaml is all it takes; nothing here or in the
   store is hard-coded per zone. */
export const securityZones = (securitySpec.elements ?? [])
  .filter((element) => typeof element.id === "string" && element.id.startsWith("zones_"))
  .map((element) => ({
    id: element.id,
    name: element.label ?? element.id,
    sensor: element.entity ?? null,
    icon: element.icon ?? "sensors",
    fill: element.fill !== false, // filled icon variant unless explicitly disabled
    statOn: element.statOn ?? "Open",
    statOff: element.statOff ?? "Closed",
  }));
