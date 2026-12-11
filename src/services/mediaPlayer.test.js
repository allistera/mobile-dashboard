import { describe, expect, it } from "vite-plus/test";
import {
  MEDIA_FEATURES,
  formatTime,
  nextRepeat,
  playbackPosition,
  supportsFeature,
} from "./mediaPlayer.js";

describe("media player helpers", () => {
  it("reads supported_features bits", () => {
    const details = { supported_features: MEDIA_FEATURES.SHUFFLE_SET | MEDIA_FEATURES.SEEK };
    expect(supportsFeature(details, MEDIA_FEATURES.SHUFFLE_SET)).toBe(true);
    expect(supportsFeature(details, MEDIA_FEATURES.REPEAT_SET)).toBe(false);
    expect(supportsFeature({}, MEDIA_FEATURES.SEEK)).toBe(false);
  });

  it("formats times and cycles repeat modes", () => {
    expect(formatTime(294)).toBe("4:54");
    expect(formatTime(5)).toBe("0:05");
    expect(["off", "all", "one", "bogus"].map(nextRepeat)).toEqual(["all", "one", "off", "all"]);
  });

  it("advances the position while playing, clamped to the duration", () => {
    const details = {
      media_duration: 100,
      media_position: 40,
      media_position_updated_at: "2026-12-11T10:00:00Z",
    };
    const later = Date.parse("2026-12-11T10:00:15Z");
    expect(playbackPosition(details, true, later).position).toBe(55);
    expect(playbackPosition(details, false, later).position).toBe(40);
    expect(playbackPosition(details, true, later + 600_000).position).toBe(100);
  });
});
