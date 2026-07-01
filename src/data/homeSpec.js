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

/* The "Quick controls" tile grid, built from every `tile_*` element in the YAML
   (in file order). Each tile is one of two kinds, chosen by `domain`:
     - light  → toggles light.turn_on/off; `brightness: true` adds a fill bar.
     - switch → toggles switch.turn_on/off (fans, plugs); `spin: true` spins the
                icon while on.
   Adding a `tile_*` element to home.yaml is all it takes to add a quick control;
   nothing here or in the store is hard-coded per tile. */
export const homeTiles = (homeSpec.elements ?? [])
  .filter((element) => typeof element.id === "string" && element.id.startsWith("tile_"))
  .map((element) => ({
    id: element.id,
    name: element.name ?? element.label ?? element.id,
    icon: element.icon ?? (element.domain === "light" ? "lightbulb" : "toggle_on"),
    fill: element.fill !== false, // filled icon variant unless explicitly disabled
    domain: element.domain ?? null,
    entity: element.entity ?? null,
    // brightness bar only for light tiles that opt in (and can dim)
    brightness: element.domain === "light" && element.brightness === true,
    spin: element.spin === true, // spin the icon while on (fans)
    statOn: element.statOn ?? "On",
    statOff: element.statOff ?? "Off",
  }));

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
