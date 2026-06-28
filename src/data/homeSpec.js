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

/* Scene chip actions, keyed by the short chip id used in HomeView's `scenes`
   list (home/night/movie/away → spec elements scene_home, …). Each chip is
   either `domain: scene` (tap → scene.turn_on) or `domain: script` (tap →
   script.turn_on, and it stays active while the script entity is "on"). */
export const homeSceneActions = Object.fromEntries(
  ["home", "night", "movie", "away"].map((id) => {
    const element = homeElements[`scene_${id}`] ?? {};
    return [id, { domain: element.domain ?? null, entity: element.entity ?? null }];
  }),
);
