/* The Unraid page's Home Assistant state-mapping spec, built from
   home-assistant/unraid.yaml. Sections come from the element id prefix. */
import unraidSpec from "../../home-assistant/unraid.yaml";
import { statSpecs } from "./statSpec.js";

const elements = unraidSpec.elements ?? [];
const withPrefix = (prefix) => elements.filter((element) => element.id.startsWith(prefix));
const entityOf = (id) => elements.find((element) => element.id === id)?.entity ?? null;

export const unraidServer = {
  status: entityOf("server_status"),
  version: entityOf("server_version"),
  upSince: entityOf("server_up_since"),
};

export const unraidStats = statSpecs(elements);

export const unraidDisks = withPrefix("disk_").map(({ id, name, entity }) => ({
  id,
  name,
  entity,
}));

/* Entities whose raw state the page reads (the stat tiles track their own). */
export const unraidEntities = [
  ...Object.values(unraidServer),
  ...unraidDisks.map(({ entity }) => entity),
].filter(Boolean);
