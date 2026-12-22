/* Quick-stat tile specs from a page's `stat_*` elements (in file order). Each
   stat is a read-only sensor value tile: `name` + `icon` + the entity's numeric
   value (rounded to `decimals`, suffixed with `unit`), drawn over a line graph
   of the sensor's last `history_hours` of history. */
export const statSpecs = (elements) =>
  (elements ?? [])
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
