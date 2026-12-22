import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

/* haLive keeps module-level singleton state (started/socket), so each test
   imports a fresh copy via resetModules. There is no DOM in the test env, so
   `document` is stubbed with a minimal fake that captures the visibilitychange
   handler the module registers — we invoke it directly to simulate the app
   moving between foreground and background. `WebSocket` is faked so we can
   count how many sockets the module opens. */

let sockets;
let visibilityHandler;
let fakeDocument;

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.closed = false;
    sockets.push(this);
  }
  send() {}
  close() {
    this.closed = true;
    this.readyState = 3;
  }
}

function setVisibility(state) {
  fakeDocument.visibilityState = state;
}

async function loadModule() {
  vi.doMock("./homeAssistant.js", () => ({
    recordLiveState: vi.fn(),
    removeLiveState: vi.fn(),
    expireStatesSnapshot: vi.fn(),
    getConfig: () => ({ url: "http://ha.local", token: "tok" }),
  }));
  return import("./haLive.js");
}

describe("haLive foreground-only streaming", () => {
  let realWebSocket;

  beforeEach(() => {
    vi.resetModules();
    sockets = [];
    visibilityHandler = null;
    fakeDocument = {
      visibilityState: "visible",
      addEventListener: (type, handler) => {
        if (type === "visibilitychange") visibilityHandler = handler;
      },
    };
    vi.stubGlobal("document", fakeDocument);
    realWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = FakeSocket;
  });

  afterEach(() => {
    globalThis.WebSocket = realWebSocket;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("opens a socket when a subscriber registers while visible", async () => {
    const { onStateChange } = await loadModule();
    onStateChange(() => {});
    expect(sockets.length).toBe(1);
  });

  it("does NOT open a socket when the app starts hidden", async () => {
    setVisibility("hidden");
    const { onStateChange } = await loadModule();
    onStateChange(() => {});
    expect(sockets.length).toBe(0);
  });

  it("tears down the socket when the app is hidden", async () => {
    const { onStateChange } = await loadModule();
    onStateChange(() => {});
    expect(sockets.length).toBe(1);
    const first = sockets[0];

    setVisibility("hidden");
    visibilityHandler();

    expect(first.closed).toBe(true);
  });

  it("reconnects with a fresh socket when the app becomes visible again", async () => {
    const { onStateChange } = await loadModule();
    onStateChange(() => {});
    setVisibility("hidden");
    visibilityHandler();
    expect(sockets.length).toBe(1); // no new socket while hidden

    setVisibility("visible");
    visibilityHandler();

    expect(sockets.length).toBe(2); // reopened on return to foreground
  });
});

describe("haLive liveness watchdog", () => {
  let realWebSocket;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    sockets = [];
    fakeDocument = { visibilityState: "visible", addEventListener: () => {} };
    vi.stubGlobal("document", fakeDocument);
    realWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = FakeSocket;
  });

  afterEach(() => {
    globalThis.WebSocket = realWebSocket;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /* Drive the fake socket through auth + subscribe so the module reports live. */
  function goLive(socket) {
    const sent = [];
    socket.send = (data) => sent.push(JSON.parse(data));
    const receive = (msg) => socket.onmessage({ data: JSON.stringify(msg) });
    receive({ type: "auth_required" });
    receive({ type: "auth_ok" });
    const subscribe = sent.find((msg) => msg.type === "subscribe_entities");
    receive({ type: "result", id: subscribe.id, success: true });
    const push = (event) => receive({ type: "event", id: subscribe.id, event });
    return { sent, receive, subscribe, push };
  }

  it("retries a stalled subscription and ignores events queued by the old socket", async () => {
    const { onStateChange, isLive } = await loadModule();
    const listener = vi.fn();
    onStateChange(listener);
    const old = sockets[0];
    const queued = old.onmessage;
    queued({ data: JSON.stringify({ type: "auth_ok" }) });
    vi.advanceTimersByTime(16000);
    expect(old.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    goLive(sockets[1]);
    queued({ data: JSON.stringify({ type: "auth_invalid" }) });
    expect(isLive()).toBe(true);
    expect(sockets[1].closed).toBe(false);
  });

  it("subscribes to the configured entities only and reports changes, not the baseline", async () => {
    const { onStateChange } = await loadModule();
    const { liveEntities } = await import("../data/liveEntities.js");
    const listener = vi.fn();
    onStateChange(listener);
    const { subscribe, push } = goLive(sockets[0]);
    expect(subscribe.entity_ids).toEqual(liveEntities);
    expect(liveEntities).toEqual(
      expect.arrayContaining(["alarm_control_panel.alarmo", "binary_sensor.front_door_contact"]),
    );

    push({ a: { "binary_sensor.front_door_contact": { s: "on", a: { x: 1 }, lc: 1767261600 } } });
    expect(listener).not.toHaveBeenCalled(); // already open: not news
    push({ c: { "binary_sensor.front_door_contact": { "+": { s: "off", lc: 1767261601 } } } });
    expect(listener.mock.calls).toEqual([
      [
        "binary_sensor.front_door_contact",
        expect.objectContaining({ state: "off", attributes: { x: 1 } }),
      ],
    ]);
  });

  it("stays live while pongs keep arriving", async () => {
    const { onStateChange, isLive } = await loadModule();
    onStateChange(() => {});
    const { sent, receive } = goLive(sockets[0]);
    expect(isLive()).toBe(true);

    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(30000);
      const ping = sent.findLast((msg) => msg.type === "ping");
      receive({ type: "pong", id: ping.id });
    }
    expect(isLive()).toBe(true);
    expect(sockets.length).toBe(1);
  });

  it("drops a silently dead socket and reconnects", async () => {
    const { onStateChange, isLive } = await loadModule();
    onStateChange(() => {});
    goLive(sockets[0]);

    vi.advanceTimersByTime(30000); // first ping, never answered
    expect(isLive()).toBe(true);
    vi.advanceTimersByTime(30000); // 60s of silence > liveness timeout
    expect(isLive()).toBe(false);
    expect(sockets[0].closed).toBe(true);

    vi.advanceTimersByTime(1000); // reconnect backoff
    expect(sockets.length).toBe(2);
  });
});
