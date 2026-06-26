/* Static room catalogue shared by the Rooms grid and the Room detail screen.
   `photo` is the full CSS `background:` declaration so the swatch gradients
   match the original design exactly. */
export const rooms = [
  {
    id: "living-room",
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
    id: "bedroom",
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
    id: "kitchen",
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
    id: "bathroom",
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
    id: "office",
    name: "Office",
    gridStat: "4 devices · 2 on",
    detailSub: "4 devices · 2 on",
    on: true,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.85 0.025 285) 0 12px,oklch(0.81 0.03 288) 12px 24px)",
    tagColor: "oklch(0.45 0.03 286)",
    tagText: "home office",
    icon: "desk",
    iconColor: "var(--accent-deep)",
  },
  {
    id: "garage",
    name: "Garage",
    gridStat: "2 devices · Off",
    detailSub: "2 devices · Off",
    on: false,
    photo:
      "background:repeating-linear-gradient(45deg,oklch(0.86 0.022 120) 0 12px,oklch(0.82 0.028 120) 12px 24px)",
    tagColor: "oklch(0.45 0.03 120)",
    tagText: "garage",
    icon: "garage",
    iconColor: "var(--text)",
  },
];

export function findRoom(id) {
  return rooms.find((room) => room.id === id) ?? rooms[0];
}
