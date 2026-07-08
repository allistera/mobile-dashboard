/* Minimal Home Assistant REST client for the dashboard.

   The Hubs screen persists a verified connection (base URL + long-lived access
   token) to localStorage; this module reads it back and fetches live entity
   state so views can show real device values instead of design placeholders. */

const STORAGE_KEY = "homeAssistant";
const FETCH_TIMEOUT_MS = 15000; // a hung tunnel must not pile up open requests

/* Read the saved connection. Returns null when nothing is configured yet, so
   callers can fall back to their default/placeholder value silently. */
export function getConfig() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const url = (stored.url ?? "").trim().replace(/\/+$/, "");
    const token = (stored.token ?? "").trim();
    if (!url || !token) return null;
    return { url, token };
  } catch {
    return null;
  }
}

/* Authenticated fetch against the configured HA with a hard timeout, shared
   by every API helper below. Resolves with the parsed JSON body. */
async function haFetch(path, options = {}) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const { timeoutMs = FETCH_TIMEOUT_MS, ...fetchOptions } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${config.url}${path}`, {
      ...fetchOptions,
      headers: { Authorization: `Bearer ${config.token}`, ...fetchOptions.headers },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Home Assistant returned ${response.status} for ${path.split("?")[0]}.`);
    }
    return await response.json();
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("Home Assistant request timed out.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* Fetch a single entity's state object from the REST API.
   GET /api/states/<entity_id> → { state, attributes, last_changed, ... }. */
export function fetchState(entityId) {
  return haFetch(`/api/states/${entityId}`);
}

/* Call a Home Assistant service to change device state.
   POST /api/services/<domain>/<service> with a JSON body (entity_id + data). */
export function callService(domain, service, data) {
  return haFetch(`/api/services/${domain}/${service}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/* One /api/states call shared by everything that polls in the same window.
   Resolves to a map of entity_id → state object; concurrent callers share the
   in-flight request and the result is reused for a few seconds, so the
   screens' per-entity fan-outs collapse into a single dump per poll. */
const STATES_CACHE_MS = 5000;
let statesCache = null; // { at, promise }
export function fetchStatesMap() {
  const now = Date.now();
  if (statesCache && now - statesCache.at < STATES_CACHE_MS) return statesCache.promise;
  const promise = haFetch("/api/states").then((states) => {
    const map = {};
    for (const state of states) map[state.entity_id] = state;
    return map;
  });
  statesCache = { at: now, promise };
  promise.catch(() => {
    if (statesCache?.promise === promise) statesCache = null; // don't cache failures
  });
  return promise;
}

/* Run a batch of WebSocket API commands over one short-lived connection and
   resolve with their results in order. Needed for registry data (categories,
   labels, …) that the REST API does not expose. */
export function wsCommands(commands) {
  const config = getConfig();
  if (!config) return Promise.reject(new Error("Home Assistant is not connected."));
  if (!commands.length) return Promise.resolve([]);

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${config.url.replace(/^http/, "ws")}/api/websocket`);
    const results = Array.from({ length: commands.length });
    let pending = commands.length;
    let settled = false;
    const timer = setTimeout(() => fail("Home Assistant WebSocket timed out."), 10000);
    function fail(message) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.close();
      reject(new Error(message));
    }
    ws.onerror = () => fail("Could not reach the Home Assistant WebSocket.");
    ws.onclose = () => fail("The Home Assistant WebSocket closed unexpectedly.");
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return fail("Home Assistant sent an unreadable WebSocket message.");
      }
      if (msg.type === "auth_required") {
        ws.send(JSON.stringify({ type: "auth", access_token: config.token }));
      } else if (msg.type === "auth_invalid") {
        fail("Connection refused — the API token was rejected.");
      } else if (msg.type === "auth_ok") {
        commands.forEach((command, index) =>
          ws.send(JSON.stringify({ id: index + 1, ...command })),
        );
      } else if (msg.type === "result") {
        if (!msg.success) return fail(msg.error?.message ?? "WebSocket command failed.");
        results[msg.id - 1] = msg.result;
        pending -= 1;
        if (pending === 0 && !settled) {
          settled = true;
          clearTimeout(timer);
          ws.onclose = null; // the deliberate close below isn't a failure
          ws.close();
          resolve(results);
        }
      }
    };
  });
}

/* Ask a Home Assistant conversation agent (e.g. the Claude integration) a
   one-shot question. POST /api/conversation/process → the agent's plain-text
   reply. LLM agents can take a while, so this call gets a longer timeout. */
export async function converse(text, agentId) {
  const result = await haFetch("/api/conversation/process", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, agent_id: agentId, language: "en" }),
    timeoutMs: 30000,
  });
  const speech = result?.response?.speech?.plain?.speech;
  if (!speech) throw new Error("The agent returned no answer.");
  return speech;
}

/* Fetch one automation's full config (triggers/conditions/actions) by its
   automation id (the state's attributes.id, not the entity_id). 404s for
   YAML-defined automations the config API can't see. */
export function fetchAutomationConfig(automationId) {
  return haFetch(`/api/config/automation/config/${automationId}`);
}

/* Create (or overwrite) an automation. POST /api/config/automation/config/<id>
   with the config JSON — HA validates the shape, stores it in
   automations.yaml, and reloads automations automatically. */
export function saveAutomationConfig(automationId, config) {
  return haFetch(`/api/config/automation/config/${automationId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
}

/* Fetch the logbook: every individual event (state change, automation
   trigger, …) Home Assistant recorded since `startIso`, oldest first.
   GET /api/logbook/<start> → [{ when, name, message, entity_id, state,
   domain, … }]. */
export function fetchLogbook(startIso) {
  return haFetch(`/api/logbook/${startIso}`);
}

/* Fetch recent state changes for a set of entities.
   GET /api/history/period/<start>?filter_entity_id=a,b,c — returns one array
   of state points per entity. minimal_response trims points to
   { state, last_changed } (only each array's first point carries entity_id),
   and the first point per entity is the state AT the window start, not a
   change within it — callers should filter on the timestamp. */
export function fetchHistory(entityIds, startIso) {
  const params = new URLSearchParams({
    filter_entity_id: entityIds.join(","),
    minimal_response: "",
    no_attributes: "",
  });
  return haFetch(`/api/history/period/${startIso}?${params}`);
}

/* Resolve an entity_picture / media image to an absolute URL the browser can
   load directly. HA serves these as token-signed paths (e.g.
   /api/media_player_proxy/...?token=...), so no auth header is needed — we just
   prepend the configured base URL. Already-absolute URLs pass through. */
export function resolveImageUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//.test(path)) return path;
  const config = getConfig();
  if (!config) return "";
  return `${config.url}${path.startsWith("/") ? "" : "/"}${path}`;
}

/* Binary-ish sensor states that read as "active": a security zone counts as
   open/insecure, a presence sensor as occupied. One shared set so the two
   notions can't drift apart (door/window/lock sensors only ever report the
   first three; presence/occupancy sensors the rest). */
export const ACTIVE_STATES = new Set(["on", "open", "unlocked", "detected", "home", "occupied"]);

/* Resolve a home.yaml `value:` path against a fetched state object:
   "state" → entity.state; "attributes.<name>" → entity.attributes[name]. */
export function readValue(stateObj, path = "state") {
  if (path === "state") return stateObj.state;
  if (path.startsWith("attributes.")) {
    return stateObj.attributes?.[path.slice("attributes.".length)];
  }
  return undefined;
}
