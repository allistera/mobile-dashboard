/* Static room catalogue shared by the Rooms grid and the Room detail screen.
   `photo` is the full CSS `background:` declaration so the swatch gradients
   match the original design exactly. */
export const rooms = [
  {
    id: "living-room",
    floor: "downstairs",
    name: "Living Room",
    gridStat: "5 devices · 3 on",
    detailSub: "5 devices · 3 on · 23°",
    on: true,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.84 0.025 60) 0 12px,oklch(0.8 0.03 52) 12px 24px)",
    tagColor: "oklch(0.45 0.03 55)",
    tagText: "living room",
    icon: "weekend",
    iconColor: "var(--accent-deep)",
  },
  {
    id: "kitchen",
    floor: "downstairs",
    name: "Kitchen",
    gridStat: "6 devices · Off",
    detailSub: "6 devices · Off",
    on: false,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.03 45) 0 12px,oklch(0.81 0.035 40) 12px 24px)",
    tagColor: "oklch(0.45 0.035 42)",
    tagText: "kitchen",
    icon: "countertops",
    iconColor: "var(--text)",
  },
  {
    id: "hallway",
    floor: "downstairs",
    name: "Hallway",
    gridStat: "3 devices · 1 on",
    detailSub: "3 devices · 1 on",
    on: true,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.025 150) 0 12px,oklch(0.81 0.03 152) 12px 24px)",
    tagColor: "oklch(0.45 0.03 150)",
    tagText: "hallway",
    icon: "door_front",
    iconColor: "var(--accent-deep)",
  },
  {
    id: "toilet",
    floor: "downstairs",
    name: "Toilet",
    gridStat: "1 device · Off",
    detailSub: "1 device · Off",
    on: false,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.022 190) 0 12px,oklch(0.81 0.028 192) 12px 24px)",
    tagColor: "oklch(0.45 0.03 190)",
    tagText: "toilet",
    icon: "wc",
    iconColor: "var(--text)",
  },
  {
    id: "bathroom",
    floor: "upstairs",
    name: "Bathroom",
    gridStat: "3 devices · Off",
    detailSub: "3 devices · Off",
    on: false,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.022 215) 0 12px,oklch(0.81 0.028 218) 12px 24px)",
    tagColor: "oklch(0.45 0.03 216)",
    tagText: "bathroom",
    icon: "bathtub",
    iconColor: "var(--text)",
  },
  {
    id: "bedroom",
    floor: "upstairs",
    name: "Bedroom",
    gridStat: "4 devices · 1 on",
    detailSub: "4 devices · 1 on",
    on: true,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.025 330) 0 12px,oklch(0.81 0.03 332) 12px 24px)",
    tagColor: "oklch(0.45 0.03 330)",
    tagText: "bedroom",
    icon: "bed",
    iconColor: "var(--accent-deep)",
  },
  {
    id: "jaicobs-room",
    floor: "upstairs",
    name: "Jaicob's Room",
    gridStat: "3 devices · Off",
    detailSub: "3 devices · Off",
    on: false,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.025 265) 0 12px,oklch(0.81 0.03 268) 12px 24px)",
    tagColor: "oklch(0.45 0.03 266)",
    tagText: "jaicob's room",
    icon: "child_care",
    iconColor: "var(--text)",
  },
  {
    id: "elsies-room",
    floor: "upstairs",
    name: "Elsie's Room",
    gridStat: "3 devices · 2 on",
    detailSub: "3 devices · 2 on",
    on: true,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.028 15) 0 12px,oklch(0.81 0.033 18) 12px 24px)",
    tagColor: "oklch(0.45 0.035 16)",
    tagText: "elsie's room",
    icon: "toys",
    iconColor: "var(--accent-deep)",
  },
];

export function findRoom(id) {
  return rooms.find((room) => room.id === id) ?? rooms[0];
}
