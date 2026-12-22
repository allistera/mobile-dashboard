/* Live state push from Home Assistant over its WebSocket API.

   One persistent connection subscribes to the entities the screens show (see
   data/liveEntities.js) and fans their changes out to registered handlers, so lights flipped from a wall switch (or any
   other app) update here in real time instead of waiting for the next 30s
   REST poll. The polling in the views stays as the initial load + fallback
   (slowed to a reconciliation pass while the socket is live) —
   this module fails silently and keeps retrying, matching the app's
   "unreachable HA never breaks the UI" rule. */

import { liveEntities } from "../data/liveEntities.js";
import { applyCompressedEvent } from "./compressedStates.js";
import {
  expireStatesSnapshot,
  getConfig,
  recordLiveState,
  removeLiveState,
} from "./homeAssistant.js";

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const PING_MS = 30000; // keep proxies/tunnels from dropping a quiet socket
// A socket that has heard nothing (not even a pong) for this long is dead —
// typically a phone that switched networks, where no close event ever arrives.
// Views slow their polling while live, so a silently dead socket must not keep
// reporting live.
export const LIVENESS_TIMEOUT_MS = PING_MS + 15000;

const stateHandlers = new Set(); // (entityId, newState) => void
const connectHandlers = new Set(); // () => void, fired on every (re)connect
let socket = null;
let started = false;
let live = false;
let reconnectDelay = RECONNECT_MIN_MS;
let reconnectTimer = null;
let pingTimer = null;
let handshakeTimer = null;
let lastMessageAt = 0;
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
  document.addEventListener("visibilitychange", handleVisibility);
  // Only open the stream in the foreground. If the app starts hidden, wait for
  // it to become visible (handleVisibility) before connecting.
  if (document.visibilityState !== "hidden") connect();
}

/* Foreground-gate the stream. Holding the socket (its updates and 30s pings) open
   while the app is backgrounded is work nobody is watching. Drop it when hidden; on return, reconnect from
   scratch — the onLiveConnect handlers do a full refresh to catch the gap. */
function handleVisibility() {
  if (!started) return;
  if (document.visibilityState === "hidden") {
    teardown(); // stop streaming while nobody is looking
    return;
  }
  reconnectDelay = RECONNECT_MIN_MS;
  teardown();
  connect();
}

function teardown() {
  clearTimeout(reconnectTimer);
  clearInterval(pingTimer);
  clearTimeout(handshakeTimer);
  if (live) expireStatesSnapshot();
  live = false;
  if (socket) {
    socket.onclose = null; // deliberate close — don't double-schedule
    socket.onerror = null;
    socket.onmessage = null;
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
  // Foreground-only: a reconnect timer that fires after the app was hidden
  // must not reopen the socket.
  if (globalThis.document?.visibilityState === "hidden") return;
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
  let states = null; // entity id → state object; null until the first event

  // The ping watchdog only starts once the subscription succeeds.
  handshakeTimer = setTimeout(scheduleReconnect, 15000);
  ws.onerror = () => scheduleReconnect();
  ws.onclose = () => scheduleReconnect();
  ws.onmessage = (event) => {
    if (ws !== socket) return;
    lastMessageAt = Date.now();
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
        JSON.stringify({ id: subscribeId, type: "subscribe_entities", entity_ids: liveEntities }),
      );
    } else if (msg.type === "result" && msg.id === subscribeId) {
      if (!msg.success) return scheduleReconnect();
      clearTimeout(handshakeTimer);
      live = true;
      reconnectDelay = RECONNECT_MIN_MS;
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (Date.now() - lastMessageAt > LIVENESS_TIMEOUT_MS) {
          scheduleReconnect(); // no pong since the last ping: reconnect
          return;
        }
        try {
          ws.send(JSON.stringify({ id: nextId++, type: "ping" }));
        } catch {
          // send failed — onclose will handle the reconnect
        }
      }, PING_MS);
      for (const handler of connectHandlers) handler();
    } else if (msg.type === "event" && msg.id === subscribeId) {
      // The first event is where everything stands now, not something that
      // just happened: it refreshes the snapshot but mustn't raise alerts.
      const isBaseline = states === null;
      states ??= new Map();
      for (const entityId of applyCompressedEvent(states, msg.event)) {
        const state = states.get(entityId);
        recordLiveState(entityId, state);
        if (isBaseline) continue;
        for (const handler of stateHandlers) handler(entityId, state);
      }
      for (const entityId of msg.event.r ?? []) removeLiveState(entityId);
    }
  };
}
