/* Quick-stat tile specs from a page's `stat_*` elements (in file order).
   Sensor stats show a numeric value (rounded to `decimals`, suffixed with
   `unit`) over a line graph of the last `history_hours` of history. Event stats
   show when the entity last fired (optionally filtered to `event_type`).
   Binary sensor stats show when the sensor was last on, falling back to the
   history of the event entity in `fallback_entity` until it has been on. */
export const statSpecs = (elements) =>
  (elements ?? [])
    .filter((element) => element.id.startsWith("stat_"))
    .map((element) => ({
      id: element.id,
      name: element.name ?? element.label ?? element.id,
      icon: element.icon ?? "monitoring",
      fill: element.fill !== false,
      domain: element.domain ?? "sensor",
      entity: element.entity ?? null,
      eventType: element.event_type ?? null,
      fallbackEntity: element.fallback_entity ?? null,
      valuePath: element.value ?? "state",
      unit: element.unit ?? "",
      decimals: Number.isFinite(element.decimals) ? element.decimals : 0,
      hours: Number.isFinite(element.history_hours) ? element.history_hours : 24,
    }));
