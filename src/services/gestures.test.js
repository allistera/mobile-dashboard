import { describe, expect, it } from "vite-plus/test";
import { stepIndex, swipeDirection } from "./gestures.js";

describe("swipeDirection", () => {
  it("swipe left steps forward, swipe right steps back", () => {
    expect(swipeDirection(-120, 5)).toBe(1);
    expect(swipeDirection(120, -5)).toBe(-1);
  });

  it("ignores drags shorter than the threshold (taps)", () => {
    expect(swipeDirection(0, 0)).toBe(0);
    expect(swipeDirection(-59, 0)).toBe(0);
    expect(swipeDirection(59, 0)).toBe(0);
    expect(swipeDirection(-60, 0)).toBe(1); // threshold is inclusive
  });

  it("ignores mostly-vertical drags (scroll gestures)", () => {
    expect(swipeDirection(-80, 80)).toBe(0); // |dx| < |dy| * 1.5
    expect(swipeDirection(-80, 40)).toBe(1); // clearly horizontal
  });

  it("respects a custom threshold", () => {
    expect(swipeDirection(-30, 0, 25)).toBe(1);
    expect(swipeDirection(-30, 0, 40)).toBe(0);
  });
});

describe("stepIndex", () => {
  it("steps forward and back within bounds", () => {
    expect(stepIndex(1, 1, 4)).toBe(2);
    expect(stepIndex(2, -1, 4)).toBe(1);
  });

  it("wraps at both ends", () => {
    expect(stepIndex(3, 1, 4)).toBe(0);
    expect(stepIndex(0, -1, 4)).toBe(3);
  });
});
