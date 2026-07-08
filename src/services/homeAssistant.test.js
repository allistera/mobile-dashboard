import { describe, expect, it } from "vite-plus/test";
import { ACTIVE_STATES, readValue, resolveImageUrl } from "./homeAssistant.js";

describe("readValue", () => {
  const state = { state: "21.5", attributes: { friendly_name: "Sensor", brightness: 128 } };

  it("resolves 'state' to the entity state", () => {
    expect(readValue(state, "state")).toBe("21.5");
  });

  it("defaults to the entity state", () => {
    expect(readValue(state)).toBe("21.5");
  });

  it("resolves attributes.<name> paths", () => {
    expect(readValue(state, "attributes.friendly_name")).toBe("Sensor");
    expect(readValue(state, "attributes.brightness")).toBe(128);
  });

  it("returns undefined for unknown paths and missing attributes", () => {
    expect(readValue(state, "attributes.nope")).toBeUndefined();
    expect(readValue(state, "garbage")).toBeUndefined();
    expect(readValue({ state: "on" }, "attributes.x")).toBeUndefined();
  });
});

describe("resolveImageUrl", () => {
  it("passes absolute URLs through untouched", () => {
    expect(resolveImageUrl("https://cdn.example/img.png")).toBe("https://cdn.example/img.png");
    expect(resolveImageUrl("http://ha.local/img.png")).toBe("http://ha.local/img.png");
  });

  it("returns empty for empty input", () => {
    expect(resolveImageUrl("")).toBe("");
    expect(resolveImageUrl(null)).toBe("");
    expect(resolveImageUrl(undefined)).toBe("");
  });

  it("returns empty for relative paths when HA is not configured", () => {
    expect(resolveImageUrl("/api/camera_proxy/camera.front?token=t")).toBe("");
  });
});

describe("ACTIVE_STATES", () => {
  it("covers open/insecure zone states and occupied presence states", () => {
    for (const active of ["on", "open", "unlocked", "detected", "home", "occupied"]) {
      expect(ACTIVE_STATES.has(active)).toBe(true);
    }
    for (const inactive of ["off", "closed", "locked", "not_home", "unavailable", "unknown"]) {
      expect(ACTIVE_STATES.has(inactive)).toBe(false);
    }
  });
});
