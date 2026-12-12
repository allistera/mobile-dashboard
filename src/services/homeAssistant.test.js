import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as homeAssistant from "./homeAssistant.js";
import { ACTIVE_STATES, readValue, resolveImageUrl } from "./homeAssistant.js";

function memoryStorage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    key(index) {
      return [...values.keys()][index] ?? null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

describe("Home Assistant connection lifecycle", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts only configured HTTP protocols and normalizes trailing slashes", () => {
    expect(homeAssistant.normalizeHomeAssistantUrl(" https://ha.example/// ")).toBe(
      "https://ha.example",
    );
    expect(() => homeAssistant.normalizeHomeAssistantUrl("data:application/json,{}")).toThrowError(
      "Use an http or https Home Assistant URL.",
    );
  });

  it("verifies the Home Assistant API response body before accepting credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "Not Home Assistant" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    await expect(
      homeAssistant.verifyConnection({ url: "https://ha.example", token: "token" }),
    ).rejects.toThrow("The server did not identify itself as Home Assistant.");
  });

  it("returns normalized verified credentials for the expected API response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "API running." }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    await expect(
      homeAssistant.verifyConnection({ url: "https://ha.example/", token: " token " }),
    ).resolves.toEqual({ url: "https://ha.example", token: "token" });
  });

  it("stores credentials for the session by default and persists only by opt-in", () => {
    homeAssistant.saveConfig({ url: "https://ha.example", token: "session-token" });
    expect(sessionStorage.getItem("homeAssistant")).toContain("session-token");
    expect(localStorage.getItem("homeAssistant")).toBeNull();
    expect(homeAssistant.getConfig()).toEqual({
      url: "https://ha.example",
      token: "session-token",
      persistent: false,
    });

    homeAssistant.saveConfig(
      { url: "https://ha.example", token: "persistent-token" },
      { persist: true },
    );
    expect(sessionStorage.getItem("homeAssistant")).toBeNull();
    expect(localStorage.getItem("homeAssistant")).toContain("persistent-token");
    expect(homeAssistant.getConfig()?.persistent).toBe(true);
  });

  it("disconnects by clearing both credential stores", () => {
    sessionStorage.setItem("homeAssistant", '{"url":"https://one","token":"a"}');
    localStorage.setItem("homeAssistant", '{"url":"https://two","token":"b"}');
    homeAssistant.clearConfig();
    expect(sessionStorage.getItem("homeAssistant")).toBeNull();
    expect(localStorage.getItem("homeAssistant")).toBeNull();
    expect(homeAssistant.getConfig()).toBeNull();
  });
});

describe("shared states map", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const statesResponse = (states) =>
    new Response(JSON.stringify(states), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });

  it("does not serve the previous hub's cached states after switching hubs", async () => {
    homeAssistant.saveConfig({ url: "https://one.example", token: "a" });
    const fetchMock = vi.fn(async (url) =>
      statesResponse([{ entity_id: url.startsWith("https://one") ? "light.one" : "light.two" }]),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(Object.keys(await homeAssistant.fetchStatesMap())).toEqual(["light.one"]);
    homeAssistant.saveConfig({ url: "https://two.example", token: "b" });
    expect(Object.keys(await homeAssistant.fetchStatesMap())).toEqual(["light.two"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("preserves pushes during a slow snapshot and when reusing it across screens", async () => {
    vi.useFakeTimers();
    try {
      homeAssistant.saveConfig({ url: "https://ha.example", token: "token" });
      const { promise, resolve } = Promise.withResolvers();
      const fetchMock = vi.fn(() => promise);
      vi.stubGlobal("fetch", fetchMock);
      const first = homeAssistant.fetchStatesMap();
      vi.advanceTimersByTime(5100);
      expect(homeAssistant.fetchStatesMap()).toBe(first);
      const id = "light.hall";
      homeAssistant.recordLiveState(id, { state: "on" });
      resolve(statesResponse([{ entity_id: id, state: "off" }]));
      expect((await first)[id].state).toBe("on");
      homeAssistant.recordLiveState(id, { state: "off" });
      expect((await homeAssistant.fetchStatesMap())[id].state).toBe("off");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      homeAssistant.expireStatesSnapshot();
      fetchMock.mockResolvedValueOnce(statesResponse([{ entity_id: id, state: "on" }]));
      expect((await homeAssistant.fetchStatesMap())[id].state).toBe("on");
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards an in-flight snapshot when the hub changes", async () => {
    homeAssistant.saveConfig({ url: "https://one.example", token: "a" });
    vi.stubGlobal("fetch", async () => statesResponse([{ entity_id: "light.one" }]));
    const old = homeAssistant.fetchStatesMap();
    homeAssistant.saveConfig({ url: "https://two.example", token: "b" });
    await expect(old).rejects.toThrow("superseded");
  });

  it("skips per-entity fallbacks while the latest states refresh has failed", async () => {
    homeAssistant.saveConfig({ url: "https://ha.example", token: "token" });
    const fetchMock = vi.fn(async () => new Response("", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(homeAssistant.fetchStatesMap()).rejects.toThrow();
    await expect(homeAssistant.stateOf("light.kitchen", null)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // a single-entity map (live push) is still served
    const pushed = { state: "on" };
    await expect(homeAssistant.stateOf("light.kitchen", { "light.kitchen": pushed })).resolves.toBe(
      pushed,
    );

    // once a refresh succeeds the per-entity fallback works again
    fetchMock.mockImplementation(async (url) =>
      url.endsWith("/api/states")
        ? statesResponse([])
        : statesResponse({ entity_id: "light.kitchen", state: "off" }),
    );
    await homeAssistant.fetchStatesMap();
    await expect(homeAssistant.stateOf("light.kitchen", null)).resolves.toEqual({
      entity_id: "light.kitchen",
      state: "off",
    });
  });

  it("resumes per-entity reads after the window even while the dump keeps failing", async () => {
    vi.useFakeTimers();
    try {
      homeAssistant.saveConfig({ url: "https://ha.example", token: "token" });
      const fetchMock = vi.fn(async (url) =>
        url.endsWith("/api/states")
          ? new Response("", { status: 504 })
          : statesResponse({ entity_id: "light.kitchen", state: "on" }),
      );
      vi.stubGlobal("fetch", fetchMock);

      await expect(homeAssistant.fetchStatesMap()).rejects.toThrow();
      expect(homeAssistant.statesRefreshFailing()).toBe(true);
      vi.advanceTimersByTime(30000);
      await expect(homeAssistant.fetchStatesMap()).rejects.toThrow(); // a poll 30s later
      await expect(homeAssistant.stateOf("light.kitchen", null)).rejects.toThrow();

      vi.advanceTimersByTime(31000); // 61s after the first failure
      await expect(homeAssistant.stateOf("light.kitchen", null)).resolves.toMatchObject({
        state: "on",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("audited Home Assistant commands", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    homeAssistant.saveConfig({ url: "https://ha.example", token: "token" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cancels a YAML-confirmed dangerous command before sending it", async () => {
    vi.stubGlobal("confirm", () => false);
    vi.stubGlobal("fetch", async () => {
      throw new Error("A cancelled command must not reach Home Assistant.");
    });

    await expect(
      homeAssistant.executeCommand({
        domain: "lock",
        service: "unlock",
        data: { entity_id: "lock.front_door" },
        label: "Unlock Front Door",
      }),
    ).resolves.toEqual({ cancelled: true });

    expect(homeAssistant.getCommandAudit()[0]).toEqual(
      expect.objectContaining({
        command: "lock.unlock",
        entityId: "lock.front_door",
        label: "Unlock Front Door",
        status: "cancelled",
      }),
    );
  });

  it("records confirmed successful commands", async () => {
    vi.stubGlobal("confirm", () => true);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }),
      ),
    );

    await homeAssistant.executeCommand({
      domain: "lock",
      service: "unlock",
      data: { entity_id: "lock.front_door" },
      label: "Unlock Front Door",
    });

    expect(homeAssistant.getCommandAudit()[0]).toEqual(
      expect.objectContaining({
        command: "lock.unlock",
        confirmed: true,
        status: "succeeded",
      }),
    );
  });

  it("records failures and rethrows them for UI rollback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "rejected" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    await expect(
      homeAssistant.executeCommand({
        domain: "light",
        service: "turn_on",
        data: { entity_id: "light.kitchen" },
        label: "Turn on Kitchen",
      }),
    ).rejects.toThrow("Home Assistant returned 500");

    expect(homeAssistant.getCommandAudit()[0]).toEqual(
      expect.objectContaining({
        command: "light.turn_on",
        entityId: "light.kitchen",
        status: "failed",
      }),
    );
  });

  it("clears the command audit trail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }),
      ),
    );
    await homeAssistant.executeCommand({
      domain: "light",
      service: "turn_on",
      data: { entity_id: "light.kitchen" },
      label: "Turn on Kitchen",
    });
    homeAssistant.clearCommandAudit();
    expect(homeAssistant.getCommandAudit()).toEqual([]);
  });
});

describe("automation configuration lifecycle", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
    homeAssistant.saveConfig({ url: "https://ha.example", token: "token" });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("deletes a stale automation through an encoded config path", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await homeAssistant.deleteAutomationConfig("mobile dashboard old");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://ha.example/api/config/automation/config/mobile%20dashboard%20old",
      expect.objectContaining({ method: "DELETE" }),
    );
  });
});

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
