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
