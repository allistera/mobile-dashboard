/* The home page's Home Assistant state-mapping spec, imported directly from the
   YAML so it is the single source of truth (no duplicated config in the store).
   See home-assistant/home.yaml + its README. */
import homeSpec from "../../home-assistant/home.yaml";

/* Map of element id → its full spec object, so views/store can read per-element
   options (display, brightness, …) straight from the YAML. */
export const homeElements = Object.fromEntries(
  (homeSpec.elements ?? []).map((element) => [element.id, element]),
);

/* Map of element id → whether to render it. `display:` is optional in the spec
   and defaults to true, so an element is hidden only when it explicitly sets
   `display: false`. */
export const homeDisplay = Object.fromEntries(
  Object.values(homeElements).map((element) => [element.id, element.display !== false]),
);

/* The scene chip row, straight from the YAML `chips:` list (label + icon are
   shown; domain + entity drive the tap action). Add/remove/reorder chips in
   home.yaml and the row follows. Each chip is either `domain: scene` (tap →
   scene.turn_on) or `domain: script` (tap → script.turn_on, and it stays active
   while the script entity is "on"). */
export const homeChips = (homeSpec.chips ?? []).map((chip) => ({
  id: chip.id,
  label: chip.label ?? chip.id,
  icon: chip.icon ?? "bolt",
  domain: chip.domain ?? null,
  entity: chip.entity ?? null,
}));
