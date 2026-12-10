import { describe, expect, it } from "vite-plus/test";
import { findRoom, rooms } from "./rooms.js";

/* The rooms catalogue is built from home-assistant/rooms.yaml — these tests
   pin the loader's shape guarantees rather than the YAML's contents. */

describe("rooms loader", () => {
  it("builds every room with the fields the views rely on", () => {
    expect(rooms.length).toBeGreaterThan(0);
    for (const room of rooms) {
      expect(room.id).toBeTruthy();
      expect(room.name).toEqual(expect.any(String));
      expect(room.on).toEqual(expect.any(Boolean));
      expect(room.photo).toContain("background");
      expect(Array.isArray(room.secondaryLights)).toBe(true);
    }
  });

  it("dedupes repeated secondary lights (they become row keys)", () => {
    for (const room of rooms) {
      expect(new Set(room.secondaryLights).size).toBe(room.secondaryLights.length);
    }
  });

  it("findRoom returns the matching room, or null for an unknown id", () => {
    const [first] = rooms;
    expect(findRoom(first.id)).toBe(first);
    expect(findRoom("definitely-not-a-room")).toBeNull();
  });
});
