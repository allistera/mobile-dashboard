/* Room catalogue for the Rooms grid and the Room detail screen, built from the
   `rooms:` list in home-assistant/rooms.yaml (the single source of truth — add
   or reorder rooms there, no code changes needed). Each room's swatch gradient
   and tag/icon colours are derived here from its `hue` so the YAML only has to
   carry the meaningful bits (label, floor, icon, hue, …). */
import roomsSpec from "../../home-assistant/rooms.yaml";

/* Hand-crafted backgrounds — one abstract CSS scene per room, layered
   gradients in the room's own hue so they sit inside the app's warm pastel
   palette (deep enough for the white hero text). Used full-bleed on the room
   detail hero AND as the preview swatch on the Rooms grid cards. */
const heroScenes = {
  // golden-hour glow drifting through the living room window
  "living-room":
    "background:" +
    "radial-gradient(120% 90% at 75% 18%, oklch(0.84 0.09 80 / 0.6), transparent 60%)," +
    "radial-gradient(100% 80% at 15% 90%, oklch(0.48 0.09 40 / 0.55), transparent 58%)," +
    "linear-gradient(160deg, oklch(0.72 0.07 60), oklch(0.58 0.08 45))",
  // warm ceramic tiles catching the light
  kitchen:
    "background:" +
    "linear-gradient(180deg, transparent 50%, oklch(0.52 0.08 50 / 0.4) 100%)," +
    "repeating-conic-gradient(oklch(0.78 0.06 55) 0% 25%, oklch(0.73 0.065 48) 0% 50%) 0 0 / 56px 56px",
  // sage panelling with a soft lamp glow from above
  hallway:
    "background:" +
    "radial-gradient(140% 90% at 50% 0%, oklch(0.8 0.05 120 / 0.5), transparent 55%)," +
    "repeating-linear-gradient(90deg, oklch(0.66 0.05 150) 0 34px, oklch(0.62 0.055 148) 34px 68px)",
  // little aqua mosaic tiles
  toilet:
    "background:" +
    "radial-gradient(oklch(0.76 0.06 190 / 0.75) 22%, transparent 25%) 0 0 / 26px 26px," +
    "radial-gradient(oklch(0.7 0.06 200 / 0.5) 22%, transparent 25%) 13px 13px / 26px 26px," +
    "linear-gradient(170deg, oklch(0.68 0.06 190), oklch(0.58 0.07 205))",
  // steamed-up water ripples
  bathroom:
    "background:" +
    "repeating-radial-gradient(120% 60% at 50% -20%, oklch(0.78 0.05 215 / 0.4) 0 22px, transparent 22px 44px)," +
    "linear-gradient(180deg, oklch(0.72 0.05 215), oklch(0.58 0.07 228))",
  // dusky pink fading into night
  bedroom:
    "background:" +
    "radial-gradient(110% 80% at 70% 22%, oklch(0.8 0.06 350 / 0.6), transparent 60%)," +
    "radial-gradient(90% 70% at 12% 92%, oklch(0.4 0.08 300 / 0.6), transparent 60%)," +
    "linear-gradient(160deg, oklch(0.66 0.06 330), oklch(0.5 0.08 310))",
  // playful purple polka dots
  "jaicobs-room":
    "background:" +
    "radial-gradient(oklch(0.82 0.07 265 / 0.65) 18%, transparent 21%) 8px 10px / 48px 48px," +
    "radial-gradient(oklch(0.58 0.1 285 / 0.6) 14%, transparent 17%) 32px 34px / 48px 48px," +
    "linear-gradient(150deg, oklch(0.68 0.07 265), oklch(0.56 0.09 278))",
  // sunny coral rainbow arcs
  "elsies-room":
    "background:" +
    "repeating-radial-gradient(120% 100% at 50% 118%, oklch(0.8 0.08 60 / 0.4) 0 26px, transparent 26px 52px)," +
    "radial-gradient(130% 95% at 50% 115%, oklch(0.8 0.1 45 / 0.65), transparent 62%)," +
    "linear-gradient(170deg, oklch(0.7 0.08 15), oklch(0.6 0.1 28))",
};

/* Fallback hero for rooms without a hand-made scene: deeper two-tone stripes
   in the room's hue (the pre-scene look, tinted per room). */
function heroFallback(hue) {
  return (
    `background:repeating-linear-gradient(45deg,` +
    `oklch(0.7 0.045 ${hue}) 0 16px,oklch(0.655 0.055 ${hue - 5}) 16px 32px)`
  );
}

export const rooms = (roomsSpec.rooms ?? []).map((room) => {
  const on = room.active === true;
  return {
    id: room.id,
    name: room.label ?? room.id,
    floor: room.floor ?? null,
    icon: room.icon ?? "home_rooms",
    on, // design-fallback seed; RoomsView derives the live value from HA states
    // the grid card swatch shows the same scene the detail hero uses
    photo: heroScenes[room.id] ?? heroFallback(room.hue ?? 0),
    hero: heroScenes[room.id] ?? heroFallback(room.hue ?? 0),
    // HA wiring (all optional): the detail dial drives primaryLight and shows
    // tempSensor in its centre; the rest are declared for future wiring.
    primaryLight: room.primary_light ?? null,
    secondaryLights: [...new Set(room.secondary_lights ?? [])], // dedupe — repeats would collide as row keys
    tempSensor: room.temp_sensor ?? null,
    mediaPlayer: room.media_player ?? null,
    mediaSources: [...(room.media_sources ?? [])], // Actions sheet sources; [] = all
    climate: room.climate ?? null,
    presenceSensor: room.presence_sensor ?? null,
    sceneSelect: room.scene_select ?? null, // Hue scene select backing the Moods
    // lit rooms get the deep-accent icon; quiet rooms use the neutral text colour
    iconColor: on ? "var(--accent-deep)" : "var(--text)",
  };
});

/* The room with this id, or null for an unknown id — callers must handle the
   miss rather than silently controlling a different room's devices. */
export function findRoom(id) {
  return rooms.find((room) => room.id === id) ?? null;
}
