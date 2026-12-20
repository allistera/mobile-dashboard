/* The home page's Home Assistant state-mapping spec, imported directly from the
   YAML so it is the single source of truth (no duplicated config in the store).
   See home-assistant/home.yaml + its README. */
import homeSpec from "../../home-assistant/home.yaml";

/* Map of element id → its full spec object, so views/store can read per-element
   options (display, brightness, …) straight from the YAML. */
export const homeElements = Object.fromEntries(
  (homeSpec.elements ?? []).map((element) => [element.id, element]),
);

const runtimeElement = (id, fallback = "") => ({
  entity: homeElements[id]?.entity ?? null,
  value: homeElements[id]?.value ?? "state",
  fallback: homeElements[id]?.fallback ?? fallback,
});

/* Runtime entity mappings used by the store. Keeping this projection beside
   the YAML import makes the YAML the single source of truth while presenting a
   compact interface to the rest of the app. */
export const homeRuntime = {
  outdoorTemperature: runtimeElement("outdoor_temperature", null),
  currentTemperature: {
    entity: homeElements.climate_current_temp?.entity ?? null,
    value: homeElements.climate_current_temp?.value ?? "state",
    fallback: homeElements.climate_current_temp?.fallback ?? 21,
  },
  targetTemperature: {
    entity: homeElements.climate_set_temp?.entity ?? null,
    value: homeElements.climate_set_temp?.value ?? "state",
    fallback: homeElements.climate_set_temp?.fallback ?? 23,
    min: homeElements.climate_set_temp?.min ?? 15,
    max: homeElements.climate_set_temp?.max ?? 25,
    step: homeElements.climate_set_temp?.step ?? 0.5,
  },
  climateStatus: {
    action: {
      ...runtimeElement("climate_action", "heat"),
      fallbackValue: homeElements.climate_action?.value_fallback ?? null,
    },
  },
  mediaPlayer: {
    art: runtimeElement("media_now_playing_art"),
    title: runtimeElement("media_now_playing_title", "Nothing playing"),
    source: runtimeElement("media_now_playing_source"),
    state: runtimeElement("media_play_state", "idle"),
  },
};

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
  .filter((element) => element.id.startsWith("tile_"))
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

/* The "Quick stats" grid, built from every `stat_*` element in the YAML (in
   file order). Each stat is a read-only sensor value tile: `name` + `icon` +
   the entity's numeric value (rounded to `decimals`, suffixed with `unit`),
   drawn over a line graph of the sensor's last `history_hours` of history.
   Adding a `stat_*` element to home.yaml is all it takes to add a stat. */
export const homeStats = (homeSpec.elements ?? [])
  .filter((element) => element.id.startsWith("stat_"))
  .map((element) => ({
    id: element.id,
    name: element.name ?? element.label ?? element.id,
    icon: element.icon ?? "monitoring",
    fill: element.fill !== false,
    entity: element.entity ?? null,
    valuePath: element.value ?? "state",
    unit: element.unit ?? "",
    decimals: Number.isFinite(element.decimals) ? element.decimals : 0,
    hours: Number.isFinite(element.history_hours) ? element.history_hours : 24,
    fallback: Number.isFinite(element.fallback) ? element.fallback : null,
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

/* Sources the full-screen media player's Actions sheet offers for the Home
   player (media_play_state.sources in home.yaml); [] = every source. */
export const homeMediaSources = [...(homeElements.media_play_state?.sources ?? [])];
