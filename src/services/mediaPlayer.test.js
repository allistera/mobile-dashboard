import { describe, expect, it, vi } from "vite-plus/test";
import {
  MEDIA_FEATURES,
  filterSources,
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

  it("keeps only the configured sources, in configured order", () => {
    const list = ["App Store", "BBC iPlayer", "Infuse", "Music", "Netflix", "YouTube"];
    expect(filterSources(list, ["BBC Iplayer", "Infuse", "Music", "Youtube"])).toEqual([
      "BBC iPlayer",
      "Infuse",
      "Music",
      "YouTube",
    ]);
    expect(filterSources(list, ["Missing", "Music"])).toEqual(["Music"]);
    expect(filterSources(list, [])).toEqual(list);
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

describe("findAppleTvRemote", () => {
  it("finds the remote on the same Apple TV device and ignores other players", async () => {
    vi.resetModules();
    vi.doMock("./homeAssistant.js", () => ({
      executeCommand: vi.fn(),
      wsCommands: vi.fn(async () => [
        {
          entities: [
            { ei: "media_player.atv", pl: "apple_tv", di: "d1" },
            { ei: "remote.atv", pl: "apple_tv", di: "d1" },
            { ei: "remote.other", pl: "apple_tv", di: "d2" },
            { ei: "media_player.sonos", pl: "sonos", di: "d3" },
          ],
        },
      ]),
    }));
    const { findAppleTvRemote } = await import("./mediaPlayer.js");
    expect(await findAppleTvRemote("media_player.atv")).toBe("remote.atv");
    expect(await findAppleTvRemote("media_player.sonos")).toBeNull();
    vi.doUnmock("./homeAssistant.js");
  });
});
