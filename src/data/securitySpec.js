/* The Security page's Home Assistant state-mapping spec, imported directly
   from the YAML so it is the single source of truth (no duplicated config in
   the store). See home-assistant/security.yaml. */
import securitySpec from "../../home-assistant/security.yaml";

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
      tag: element.tag ?? (element.label ?? element.id).toLowerCase(),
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
  }));
