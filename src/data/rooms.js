/* Room catalogue for the Rooms grid and the Room detail screen, built from the
   `rooms:` list in home-assistant/rooms.yaml (the single source of truth — add
   or reorder rooms there, no code changes needed). Each room's swatch gradient
   and tag/icon colours are derived here from its `hue` so the YAML only has to
   carry the meaningful bits (label, floor, icon, hue, …). */
import roomsSpec from "../../home-assistant/rooms.yaml";

/* Build the full CSS `background:` declaration for a room's swatch from its hue
   (matches the original design's diagonal two-tone gradient). */
function gradient(hue) {
  return (
    `background:repeating-linear-gradient(45deg,` +
    `oklch(0.85 0.027 ${hue}) 0 12px,oklch(0.81 0.032 ${hue + 3}) 12px 24px)`
  );
}

export const rooms = (roomsSpec.rooms ?? []).map((room) => {
  const on = room.active === true;
  const stat = room.stat ?? "";
  return {
    id: room.id,
    name: room.label ?? room.id,
    floor: room.floor ?? null,
    icon: room.icon ?? "home_rooms",
    on, // status dot until wired to live HA area state
    gridStat: stat,
    detailSub: room.detailStat ?? stat,
    photo: gradient(room.hue ?? 0),
    tagColor: `oklch(0.45 0.03 ${room.hue ?? 0})`,
    tagText: (room.label ?? room.id).toLowerCase(),
    // HA wiring (all optional): the detail dial drives primaryLight and shows
    // tempSensor in its centre; the rest are declared for future wiring.
    primaryLight: room.primary_light ?? null,
    secondaryLights: room.secondary_lights ?? [],
    tempSensor: room.temp_sensor ?? null,
    mediaPlayer: room.media_player ?? null,
    climate: room.climate ?? null,
    // lit rooms get the deep-accent icon; quiet rooms use the neutral text colour
    iconColor: on ? "var(--accent-deep)" : "var(--text)",
  };
});

export function findRoom(id) {
  return rooms.find((room) => room.id === id) ?? rooms[0];
}
