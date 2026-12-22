import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { computed } from "vue";
import { saveConfig } from "../services/homeAssistant.js";
import { createEditGuard } from "../services/editGuard.js";
import { createOptimisticCommandRunner } from "../services/uiCommandReliability.js";
import { useRoomLights } from "./useRoomLights.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

/* HA is unconfigured here, so every command rejects ("not connected") —
   the offline path the optimistic rollback exists for. */
describe("useRoomLights", () => {
  let lights;
  let errors;

  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    errors = [];
    const room = computed(() => ({
      name: "Kitchen",
      secondaryLights: ["light.kitchen_floor_lamp", "light.kitchen_strip"],
    }));
    lights = useRoomLights({
      room,
      runOptimisticCommand: createOptimisticCommandRunner((message) => errors.push(message)),
      startDrag: () => true,
      edits: createEditGuard(),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("builds a row per secondary light with a readable name and icon", () => {
    expect(lights.secLights.value.map(({ name, icon }) => ({ name, icon }))).toEqual([
      { name: "Kitchen Floor Lamp", icon: "floor_lamp" },
      { name: "Kitchen Strip", icon: "fluorescent" },
    ]);
  });

  it("applies polled state, including brightness and colour support", () => {
    lights.refreshSecondary({
      "light.kitchen_floor_lamp": {
        state: "on",
        attributes: {
          friendly_name: "kitchen  lamp",
          brightness: 128,
          supported_color_modes: ["hs"],
          hs_color: [30, 50],
        },
      },
    });
    return vi.waitFor(() => {
      const [lamp] = lights.secLights.value;
      expect(lamp).toMatchObject({
        name: "Kitchen Lamp",
        on: true,
        pct: 50,
        supportsColor: true,
        hsColor: [30, 50],
      });
    });
  });

  it("toggles optimistically and rolls back when the command fails", async () => {
    const [lamp] = lights.secLights.value;
    lamp.on = false;
    lights.toggleSecondary(lamp);
    expect(lamp.on).toBe(true);
    await vi.waitFor(() => expect(lamp.on).toBe(false));
    expect(errors.at(-1)).toBe("Home Assistant is not connected.");
  });

  it("ignores a poll that lands just after a local edit", async () => {
    saveConfig({ url: "https://ha.example", token: "token" });
    vi.stubGlobal("fetch", () => new Promise(() => {})); // the write stays in flight
    const [lamp] = lights.secLights.value;
    lamp.on = false;
    lights.toggleSecondary(lamp); // optimistic on + stamps the edit guard
    expect(lamp.on).toBe(true);
    lights.refreshSecondary({ "light.kitchen_floor_lamp": { state: "off", attributes: {} } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lamp.on).toBe(true);
  });

  it("reads a light again when a reading was ignored after a local edit", async () => {
    vi.useFakeTimers();
    try {
      saveConfig({ url: "https://ha.example", token: "token" });
      const requested = [];
      vi.stubGlobal("fetch", async (url) => {
        requested.push(url);
        const state = { state: "off", attributes: {} };
        return new Response(JSON.stringify(url.includes("/states/") ? state : []));
      });
      const [lamp] = lights.secLights.value;
      lights.toggleSecondary(lamp);
      await vi.advanceTimersByTimeAsync(1000);
      lights.refreshSecondary({ "light.kitchen_floor_lamp": { state: "off", attributes: {} } });
      await vi.advanceTimersByTimeAsync(4000);
      expect(lamp.on).toBe(true);
      await vi.advanceTimersByTimeAsync(1000);
      expect(lamp.on).toBe(false);
      // only the light in question is read
      expect(requested.filter((url) => url.includes("/states/"))).toEqual([
        "https://ha.example/api/states/light.kitchen_floor_lamp",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
