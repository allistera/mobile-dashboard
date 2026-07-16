/* Live state push from Home Assistant over its WebSocket API.

   One persistent connection subscribes to state_changed events and fans them
   out to registered handlers, so lights flipped from a wall switch (or any
   other app) update here in real time instead of waiting for the next 30s
   REST poll. The polling in the views stays as the initial load + fallback —
   this module fails silently and keeps retrying, matching the app's
   "unreachable HA never breaks the UI" rule. */

import { getConfig } from "./homeAssistant.js";

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const PING_MS = 30000; // keep proxies/tunnels from dropping a quiet socket

const stateHandlers = new Set(); // (entityId, newState) => void
const connectHandlers = new Set(); // () => void, fired on every (re)connect
let socket = null;
let started = false;
let live = false;
let reconnectDelay = RECONNECT_MIN_MS;
let reconnectTimer = null;
let pingTimer = null;
let nextId = 1;

/* Register a handler for pushed state changes. Starts the connection on the
   first subscriber. Returns an unsubscribe function. */
export function onStateChange(handler) {
  stateHandlers.add(handler);
  start();
  return () => stateHandlers.delete(handler);
}

/* Register a handler that runs each time the socket (re)connects — the
   moment to do a full refresh, since changes during the gap were missed. */
export function onLiveConnect(handler) {
  connectHandlers.add(handler);
  start();
  return () => connectHandlers.delete(handler);
}

/* Whether the push connection is currently up. */
export function isLive() {
  return live;
}

/* Drop the current socket and reconnect now — call after the Hubs screen
   saves a new URL/token. */
export function restartLive() {
  if (!started) return;
  reconnectDelay = RECONNECT_MIN_MS;
  teardown();
  connect();
}

function start() {
  if (started) return;
  started = true;
  // when the PWA comes back to the foreground, reconnect right away instead
  // of waiting out the current backoff
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !live && started) {
      reconnectDelay = RECONNECT_MIN_MS;
      teardown();
      connect();
    }
  });
  connect();
}

function teardown() {
  clearTimeout(reconnectTimer);
  clearInterval(pingTimer);
  live = false;
  if (socket) {
    socket.onclose = null; // deliberate close — don't double-schedule
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // already closed
    }
    socket = null;
  }
}

function scheduleReconnect() {
  teardown();
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, reconnectDelay);
  reconnectDelay = Math.min(RECONNECT_MAX_MS, reconnectDelay * 2);
}

function connect() {
  const config = getConfig();
  if (!config) {
    // not configured yet — check again later (the Hubs screen may save one)
    scheduleReconnect();
    return;
  }
  try {
    socket = new WebSocket(`${config.url.replace(/^http/, "ws")}/api/websocket`);
  } catch {
    scheduleReconnect();
    return;
  }
  const ws = socket;
  nextId = 1;
  let subscribeId = null;

  ws.onerror = () => scheduleReconnect();
  ws.onclose = () => scheduleReconnect();
  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg.type === "auth_required") {
      ws.send(JSON.stringify({ type: "auth", access_token: config.token }));
    } else if (msg.type === "auth_invalid") {
      // a bad token won't fix itself — stop hammering HA; restartLive() (from
      // the Hubs screen saving a new token) starts over
      teardown();
    } else if (msg.type === "auth_ok") {
      subscribeId = nextId++;
      ws.send(
        JSON.stringify({ id: subscribeId, type: "subscribe_events", event_type: "state_changed" }),
      );
    } else if (msg.type === "result" && msg.id === subscribeId) {
      if (!msg.success) return scheduleReconnect();
      live = true;
      reconnectDelay = RECONNECT_MIN_MS;
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        try {
          ws.send(JSON.stringify({ id: nextId++, type: "ping" }));
        } catch {
          // send failed — onclose will handle the reconnect
        }
      }, PING_MS);
      for (const handler of connectHandlers) handler();
    } else if (msg.type === "event" && msg.event?.event_type === "state_changed") {
      const { entity_id: entityId, new_state: newState } = msg.event.data ?? {};
      if (!entityId || !newState) return; // removed entities aren't interesting here
      for (const handler of stateHandlers) handler(entityId, newState);
    }
  };
}
