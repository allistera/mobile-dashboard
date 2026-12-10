/* Room detail wiring that isn't per room, from home-assistant/room-detail.yaml
   (validated at build time): the kelvin behind each Warmth segment and the
   Hue scene names each Mood tries, in order. */
import roomDetailSpec from "../../home-assistant/room-detail.yaml";

const element = (id) => roomDetailSpec.elements.find((item) => item.id === id) ?? {};

export const warmthKelvin = { ...element("room_color_warmth").kelvin };
export const moodScenes = Object.fromEntries(
  Object.entries(element("room_active_mood").scenes ?? {}).map(([mood, names]) => [
    mood,
    [...names],
  ]),
);
