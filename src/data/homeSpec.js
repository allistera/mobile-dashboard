/* The home page's Home Assistant state-mapping spec, imported directly from the
   YAML so it is the single source of truth (no duplicated config in the store).
   See home-assistant/home.yaml + its README. */
import homeSpec from "../../home-assistant/home.yaml";

/* Map of element id → whether to render it. `display:` is optional in the spec
   and defaults to true, so an element is hidden only when it explicitly sets
   `display: false`. */
export const homeDisplay = Object.fromEntries(
  (homeSpec.elements ?? []).map((element) => [element.id, element.display !== false]),
);
