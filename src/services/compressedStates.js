/* Home Assistant's subscribe_entities messages describe states in short form:
   `s` state, `a` attributes, `lc`/`lu` last changed/updated in epoch seconds
   (`lu` is left out when it equals `lc`). An event holds `a` (entities added,
   in full), `c` (changes: `+` what is new, `-` which attributes went away) and
   `r` (entity ids removed). */

const isoTime = (seconds) => new Date(seconds * 1000).toISOString();

/* Apply one event to `states` (a Map of entity id → full state object, in the
   REST API's shape) and return the ids that were added or changed. */
export function applyCompressedEvent(states, event) {
  const updated = [];
  for (const [entityId, { s, a, lc, lu }] of Object.entries(event.a ?? {})) {
    states.set(entityId, {
      entity_id: entityId,
      state: s,
      attributes: a ?? {},
      last_changed: isoTime(lc),
      last_updated: isoTime(lu ?? lc),
    });
    updated.push(entityId);
  }
  for (const [entityId, { "+": added = {}, "-": removed = {} }] of Object.entries(event.c ?? {})) {
    const previous = states.get(entityId);
    if (!previous) continue;
    const attributes = { ...previous.attributes, ...added.a };
    for (const name of removed.a ?? []) delete attributes[name];
    const updatedAt = added.lu ?? added.lc;
    states.set(entityId, {
      ...previous,
      state: added.s ?? previous.state,
      attributes,
      last_changed: added.lc === undefined ? previous.last_changed : isoTime(added.lc),
      last_updated: updatedAt === undefined ? previous.last_updated : isoTime(updatedAt),
    });
    updated.push(entityId);
  }
  for (const entityId of event.r ?? []) states.delete(entityId);
  return updated;
}
