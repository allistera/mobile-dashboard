import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ref } from "vue";
import { saveConfig } from "../services/homeAssistant.js";
import { actionButtonState, isActionable, stateLabel, useCameraViewer } from "./useCameraViewer.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

const light = { entity: "light.porch", name: "Porch Light", icon: "lightbulb", domain: "light" };
const lock = { entity: "lock.front", name: "Front Door", icon: "lock", domain: "lock" };

describe("isActionable", () => {
  it("only offers a toggle for states with an obvious opposite", () => {
    expect(isActionable("lock", "locked")).toBe(true);
    expect(isActionable("lock", "unlocked")).toBe(true);
    expect(isActionable("lock", "jammed")).toBe(false);
    expect(isActionable("light", "on")).toBe(true);
    expect(isActionable("light", "unavailable")).toBe(false);
    expect(isActionable("switch", "on")).toBe(false);
  });
});

describe("stateLabel", () => {
  it("capitalises HA states and reads unavailable/unknown as Unknown", () => {
    expect(stateLabel("jammed")).toBe("Jammed");
    expect(stateLabel("unavailable")).toBe("Unknown");
    expect(stateLabel("unknown")).toBe("Unknown");
  });
});

describe("actionButtonState", () => {
  it("shows a disabled loading button until the first state read", () => {
    expect(actionButtonState(light, undefined, undefined)).toEqual({
      label: "Loading...",
      iconName: "lightbulb_outline",
      btnClass: "",
      disabled: true,
      fill: false,
    });
  });

  it("reads a light as On/Off", () => {
    expect(actionButtonState(light, { state: "on" }, false)).toEqual({
      label: "On",
      iconName: "lightbulb",
      btnClass: "active-light",
      disabled: false,
      fill: true,
    });
    expect(actionButtonState(light, { state: "off" }, false)).toMatchObject({
      label: "Off",
      iconName: "lightbulb_outline",
      disabled: false,
      fill: false,
    });
  });

  it("reads a lock as Locked/Unlocked", () => {
    expect(actionButtonState(lock, { state: "locked" }, undefined)).toEqual({
      label: "Locked",
      iconName: "lock",
      btnClass: "active-lock",
      disabled: false,
      fill: true,
    });
    expect(actionButtonState(lock, { state: "unlocked" }, undefined)).toMatchObject({
      label: "Unlocked",
      iconName: "lock_open",
      btnClass: "",
    });
  });

  it("disables the button for states it can't toggle, showing the raw state", () => {
    expect(actionButtonState(lock, { state: "jammed" }, false)).toMatchObject({
      label: "Jammed",
      disabled: true,
    });
    expect(actionButtonState(light, { state: "unavailable" }, false)).toMatchObject({
      label: "Unknown",
      disabled: true,
    });
  });

  it("disables the button while a write is in flight", () => {
    expect(actionButtonState(light, { state: "on" }, true)).toMatchObject({
      label: "Loading...",
      disabled: true,
    });
  });

  it("falls back to the configured name and icon for other domains", () => {
    const action = { entity: "switch.gate", name: "Gate", icon: "fence", domain: "switch" };
    expect(actionButtonState(action, { state: "on" }, false)).toEqual({
      label: "Gate",
      iconName: "fence",
      btnClass: "",
      disabled: true,
      fill: true,
    });
  });
});

/* HA is unconfigured here, so the stream request, state reads and commands
   all reject ("not connected") — the offline path the viewer falls back on.
   There is no component instance, so the lifecycle hooks only warn. */
describe("useCameraViewer", () => {
  const front = { id: "cameras_front_door", entity: "camera.front", name: "Front", img: "/f.jpg" };
  const garden = { id: "cameras_back_garden", entity: "camera.back", name: "Back", img: "/b.jpg" };
  const side = { id: "cameras_front_garden", entity: "camera.side", name: "Side", img: "/s.jpg" };
  const actions = {
    [front.id]: [light],
    [garden.id]: [{ entity: "light.garden", name: "Garden", icon: "lightbulb", domain: "light" }],
  };
  const placeholder = { id: "cameras_placeholder", name: "Garage", bg: "x" };
  let camera;

  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("document", {
      visibilityState: "visible",
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    camera = useCameraViewer({ cameras: ref([front, placeholder, garden, side]), actions });
  });

  afterEach(() => {
    camera.closeViewer();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("lists only wired cameras for navigation", () => {
    expect(camera.wiredCameras.value.map((cam) => cam.id)).toEqual([front.id, garden.id, side.id]);
  });

  it("ignores placeholder tiles", async () => {
    await camera.openCamera(placeholder);
    expect(camera.viewer.value).toBe(null);
  });

  it("falls back to the still when no stream or MJPEG token is available", async () => {
    await camera.openCamera(front);
    expect(camera.viewer.value).toEqual({
      id: front.id,
      name: "Front",
      src: "/f.jpg",
      video: false,
    });
    expect(camera.activeActions.value).toEqual(actions[front.id]);
  });

  it("falls back to MJPEG when the stream resolves but video setup fails", async () => {
    saveConfig({ url: "https://ha.example", token: "test" });
    vi.stubGlobal(
      "fetch",
      async () => new Response(JSON.stringify({ attributes: { access_token: "test" } })),
    );
    vi.stubGlobal(
      "WebSocket",
      class {
        constructor() {
          queueMicrotask(() =>
            this.onmessage({
              data: JSON.stringify({
                type: "result",
                id: 1,
                success: true,
                result: { url: "/stream.m3u8" },
              }),
            }),
          );
        }
        close() {}
      },
    );
    const canPlayType = vi.fn(() => {
      throw new Error("Video setup failed");
    });
    camera.videoEl.value = { canPlayType, removeAttribute: vi.fn() };
    await camera.openCamera(front);
    expect(canPlayType).toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(camera.viewer.value.src).toContain("/api/camera_proxy_stream/camera.front"),
    );
    expect(camera.viewer.value.video).toBe(false);
  });

  it("records an unreadable action as unknown instead of guessing", async () => {
    await camera.openCamera(front);
    const [action] = actions[front.id];
    await vi.waitFor(() =>
      expect(camera.actionStates.value[action.entity]).toEqual({
        state: "unavailable",
        name: action.name,
      }),
    );
  });

  it("steps through wired cameras, wrapping at the ends", async () => {
    await camera.openCamera(front);
    camera.stepCamera(-1);
    expect(camera.viewer.value.id).toBe(side.id);
    camera.stepCamera(1);
    expect(camera.viewer.value.id).toBe(front.id);
    camera.stepCamera(1);
    expect(camera.viewer.value.id).toBe(garden.id);
  });

  it("swipes left to the next camera and ignores the click that follows", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await camera.openCamera(front);
    camera.onViewerPointerDown({ clientX: 200, clientY: 100 });
    camera.onViewerPointerUp({ clientX: 100, clientY: 105 });
    expect(camera.viewer.value.id).toBe(garden.id);

    camera.onBackdropClick();
    expect(camera.viewer.value).not.toBe(null);
    vi.advanceTimersByTime(400);
    camera.onBackdropClick();
    expect(camera.viewer.value).toBe(null);
  });

  it("treats a short drag as a tap and drops a cancelled one", async () => {
    await camera.openCamera(front);
    camera.onViewerPointerDown({ clientX: 200, clientY: 100 });
    camera.onViewerPointerUp({ clientX: 190, clientY: 100 });
    expect(camera.viewer.value.id).toBe(front.id);

    camera.onViewerPointerDown({ clientX: 200, clientY: 100 });
    camera.onViewerPointerCancel();
    camera.onViewerPointerUp({ clientX: 0, clientY: 100 });
    expect(camera.viewer.value.id).toBe(front.id);
  });

  it("resets the viewer and action overlay on close", async () => {
    await camera.openCamera(front);
    camera.closeViewer();
    expect(camera.viewer.value).toBe(null);
    expect(camera.activeActions.value).toEqual([]);
    expect(camera.actionPending.value).toEqual({});
    expect(camera.actionError.value).toBe("");
    expect(camera.autoplayBlocked.value).toBe(false);
  });

  it("toggles optimistically, then rolls back and surfaces a failed command", async () => {
    await camera.openCamera(front);
    const [action] = camera.activeActions.value;
    camera.actionStates.value[action.entity] = { state: "off", name: action.name };

    const done = camera.toggleAction(action);
    expect(camera.actionStates.value[action.entity].state).toBe("on");
    expect(camera.actionPending.value[action.entity]).toBe(true);
    await done;

    expect(camera.actionStates.value[action.entity].state).toBe("off");
    expect(camera.actionPending.value[action.entity]).toBe(false);
    expect(camera.actionError.value).toBe("Home Assistant is not connected.");
  });

  it("doesn't show camera A's command failure on camera B", async () => {
    await camera.openCamera(front);
    const [action] = camera.activeActions.value;
    camera.actionStates.value[action.entity] = { state: "off", name: action.name };

    const done = camera.toggleAction(action);
    camera.openCamera(garden);
    await done;
    expect(camera.actionError.value).toBe("");
  });

  it("won't send a command for a state it can't toggle", async () => {
    await camera.openCamera(front);
    const [action] = camera.activeActions.value;
    camera.actionStates.value[action.entity] = { state: "unavailable", name: action.name };

    await camera.toggleAction(action);
    expect(camera.actionStates.value[action.entity].state).toBe("unavailable");
    expect(camera.actionPending.value[action.entity]).toBe(undefined);
  });
});
