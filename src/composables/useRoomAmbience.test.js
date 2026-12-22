import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { computed } from "vue";
import { saveConfig } from "../services/homeAssistant.js";
import { createEditGuard } from "../services/editGuard.js";
import { createOptimisticCommandRunner } from "../services/uiCommandReliability.js";
import { nearestWarmth, sceneForMood, useRoomAmbience } from "./useRoomAmbience.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("ambience helpers", () => {
  it("buckets a colour temperature to the nearest warmth", () => {
    const buckets = { Warm: 2700, Neutral: 4000, Cool: 5500 };
    expect(nearestWarmth(2200, buckets)).toBe("Warm");
    expect(nearestWarmth(4300, buckets)).toBe("Neutral");
    expect(nearestWarmth(6500, buckets)).toBe("Cool");
  });

  it("picks the first mood scene the room offers", () => {
    const scenes = { movie: ["TV Lights", "Dimmed", "Nightlight"] };
    expect(sceneForMood("movie", ["Relax", "Dimmed", "Nightlight"], scenes)).toBe("Dimmed");
    expect(sceneForMood("movie", ["Relax"], scenes)).toBeNull();
  });
});

describe("useRoomAmbience", () => {
  let ambience;
  let requests;
  const room = computed(() => ({
    name: "Hallway",
    primaryLight: "light.hall",
    sceneSelect: "select.hall_scene",
  }));
  const map = {
    "light.hall": {
      state: "on",
      attributes: {
        supported_color_modes: ["color_temp", "xy"],
        color_temp_kelvin: 4830,
        min_color_temp_kelvin: 2202,
        max_color_temp_kelvin: 6535,
      },
    },
    "select.hall_scene": {
      state: "unknown",
      attributes: { options: ["Concentrate", "Nightlight", "Relax"] },
    },
  };

  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    saveConfig({ url: "https://ha.example", token: "token" });
    requests = [];
    vi.stubGlobal("fetch", async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return new Response("[]", { status: 200 });
    });
    ambience = useRoomAmbience({
      room,
      runOptimisticCommand: createOptimisticCommandRunner(() => {}),
      edits: createEditGuard(),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("reads warmth support, the current bucket and the room's scenes", async () => {
    await ambience.refreshAmbience(map);
    expect(ambience.warmthSupported.value).toBe(true);
    expect(ambience.warmth.value).toBe("Cool"); // 4830K is nearest 5500K
    expect(ambience.moodAvailable("relax")).toBe(true);
    expect(ambience.moodAvailable("focus")).toBe(true); // Concentrate
    expect(ambience.moodAvailable("movie")).toBe(true); // Nightlight
    expect(ambience.moodAvailable("bright")).toBe(false); // no Bright/Energise
  });

  it("sets warmth through color_temp_kelvin, clamped to the light", async () => {
    await ambience.refreshAmbience(map);
    ambience.setWarmth("Warm");
    expect(ambience.warmth.value).toBe("Warm");
    await flush();
    expect(requests.at(-1)).toMatchObject({
      url: "https://ha.example/api/services/light/turn_on",
      body: { entity_id: "light.hall", color_temp_kelvin: 2700 },
    });
  });

  it("clears the highlighted mood when an external scene has no matching mood", async () => {
    await ambience.refreshAmbience({ "select.hall_scene": { state: "Nightlight" } });
    expect(ambience.mood.value).toBe("movie");
    await ambience.refreshAmbience({ "select.hall_scene": { state: "Custom" } });
    expect(ambience.mood.value).toBeNull();
  });

  it("runs a mood's scene through the room's scene select", async () => {
    await ambience.refreshAmbience(map);
    ambience.setMood("movie");
    expect(ambience.mood.value).toBe("movie");
    await flush();
    expect(requests.at(-1)).toMatchObject({
      url: "https://ha.example/api/services/select/select_option",
      body: { entity_id: "select.hall_scene", option: "Nightlight" },
    });
  });

  it("does nothing for an unsupported warmth or an unavailable mood", async () => {
    await ambience.refreshAmbience({
      ...map,
      "light.hall": { state: "on", attributes: { supported_color_modes: ["onoff"] } },
    });
    ambience.setWarmth("Warm");
    ambience.setMood("bright");
    await flush();
    expect(requests).toHaveLength(0);
    expect(ambience.warmthSupported.value).toBe(false);
  });
});
