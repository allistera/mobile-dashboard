import { describe, expect, it } from "vite-plus/test";
import { candidateNames, FULL_FONT, iconLookup, SUBSET_FONT } from "../../tools/icon-font.js";

describe("icon font subset", () => {
  it("draws every icon the app uses (run `npm run icons` if this fails)", () => {
    const full = iconLookup(FULL_FONT);
    const subset = iconLookup(SUBSET_FONT);
    const icons = candidateNames().filter((name) => full(name) !== null);
    expect(icons).toEqual(expect.arrayContaining(["home", "lightbulb_outline", "door_front"]));
    expect(icons.filter((name) => subset(name) !== full(name))).toEqual([]);
  });
});
