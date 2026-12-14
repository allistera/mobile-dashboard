/* Minimal Home Assistant REST client for the dashboard.

   The Hubs screen persists a verified connection (base URL + long-lived access
   token) through the connection lifecycle below; this module reads it back
   and fetches live entity state so views can show real device values instead
   of design placeholders. */

import { connectionPolicy } from "../data/hubsSpec.js";
import { commandPolicy, securityActiveStates } from "../data/securitySpec.js";

const STORAGE_KEY = "homeAssistant";
const COMMAND_AUDIT_KEY = "homeAssistantCommandAudit";

export const COMMAND_AUDIT_EVENT = "home-assistant-command-audit";

function browserStorage(name) {
  try {
    return globalThis[name] ?? null;
  } catch {
    return null;
  }
}

function readStoredConfig(storage, persistent) {
  try {
    const stored = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "{}");
    const url = normalizeHomeAssistantUrl(stored.url ?? "");
    const token = (stored.token ?? "").trim();
    if (!url || !token) return null;
    return { url, token, persistent };
  } catch {
    return null;
  }
}

export function normalizeHomeAssistantUrl(value) {
  const input = String(value ?? "").trim();
  if (!input) throw new Error("Enter a Home Assistant URL.");
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error("Enter a valid Home Assistant URL.");
  }
  if (!connectionPolicy.allowedProtocols.includes(parsed.protocol)) {
    throw new Error("Use an http or https Home Assistant URL.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Use the Home Assistant base URL without credentials, a query, or a fragment.");
  }
  return parsed.href.replace(/\/+$/, "");
}

/* Read the saved connection. Returns null when nothing is configured yet, so
   callers can fall back to their default/placeholder value silently. */
export function getConfig() {
  return (
    readStoredConfig(browserStorage("sessionStorage"), false) ??
    readStoredConfig(browserStorage("localStorage"), true)
  );
}

export function saveConfig(config, options = {}) {
  const url = normalizeHomeAssistantUrl(config?.url);
  const token = String(config?.token ?? "").trim();
  if (!token) throw new Error("Enter a Home Assistant API token.");
  const requestedPersistent =
    options.persist ?? connectionPolicy.defaultCredentialStorage === "persistent";
  const persist = connectionPolicy.allowPersistentCredentials && requestedPersistent;
  clearConfig();
  const storage = browserStorage(persist ? "localStorage" : "sessionStorage");
  if (!storage) throw new Error("Browser storage is unavailable.");
  storage.setItem(STORAGE_KEY, JSON.stringify({ url, token }));
  return { url, token, persistent: persist };
}

export function clearConfig() {
  browserStorage("sessionStorage")?.removeItem(STORAGE_KEY);
  browserStorage("localStorage")?.removeItem(STORAGE_KEY);
  // saveConfig runs through here too: never serve the previous hub's states
  resetStatesCache();
}

function auditStorage() {
  return browserStorage("localStorage") ?? browserStorage("sessionStorage");
}

export function getCommandAudit() {
  try {
    const entries = JSON.parse(auditStorage()?.getItem(COMMAND_AUDIT_KEY) ?? "[]");
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function publishCommandAudit(entries) {
  try {
    auditStorage()?.setItem(
      COMMAND_AUDIT_KEY,
      JSON.stringify(entries.slice(0, commandPolicy.auditLimit)),
    );
  } catch {
    // Storage is best-effort; command delivery must not depend on audit space.
  }
  try {
    globalThis.dispatchEvent?.(new Event(COMMAND_AUDIT_EVENT));
  } catch {
    // EventTarget unavailable (SSR/tests) — stored entries remain readable.
  }
}

function updateCommandAudit(entry) {
  const entries = getCommandAudit().filter((item) => item.id !== entry.id);
  publishCommandAudit([entry, ...entries]);
}

export function clearCommandAudit() {
  browserStorage("localStorage")?.removeItem(COMMAND_AUDIT_KEY);
  browserStorage("sessionStorage")?.removeItem(COMMAND_AUDIT_KEY);
  try {
    globalThis.dispatchEvent?.(new Event(COMMAND_AUDIT_EVENT));
  } catch {
    // EventTarget unavailable.
  }
}

export async function executeCommand({ domain, service, data = {}, label, confirmMessage }) {
  const command = `${domain}.${service}`;
  const confirmation = confirmMessage ?? commandPolicy.confirmations[command];
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  const requestedAt = new Date().toISOString();
  const entry = {
    id,
    command,
    entityId: Array.isArray(data.entity_id) ? data.entity_id.join(", ") : (data.entity_id ?? ""),
    label: label || command,
    requestedAt,
    completedAt: null,
    confirmed: false,
    status: "requested",
    error: "",
  };
  updateCommandAudit(entry);

  if (confirmation) {
    const accepted =
      globalThis.confirm instanceof Function ? globalThis.confirm(confirmation) : false;
    if (!accepted) {
      entry.completedAt = new Date().toISOString();
      entry.status = "cancelled";
      updateCommandAudit(entry);
      return { cancelled: true };
    }
    entry.confirmed = true;
    updateCommandAudit(entry);
  }

  try {
    const result = await callService(domain, service, data);
    entry.completedAt = new Date().toISOString();
    entry.status = "succeeded";
    updateCommandAudit(entry);
    return result;
  } catch (err) {
    entry.completedAt = new Date().toISOString();
    entry.status = "failed";
    entry.error = err?.message ?? "Command failed.";
    updateCommandAudit(entry);
    throw err;
  }
}

export async function verifyConnection({ url, token }) {
  const normalizedUrl = normalizeHomeAssistantUrl(url);
  const normalizedToken = String(token ?? "").trim();
  if (!normalizedToken) throw new Error("Enter a Home Assistant API token.");
  if (globalThis.location?.protocol === "https:" && normalizedUrl.startsWith("http://")) {
    throw new Error("This https site requires an https Home Assistant URL.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), connectionPolicy.timeoutMs);
  try {
    const response = await fetch(`${normalizedUrl}/api/`, {
      headers: { Authorization: `Bearer ${normalizedToken}` },
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("Connection refused — the API token was rejected.");
    }
    if (!response.ok) {
      throw new Error(`Home Assistant responded with status ${response.status}.`);
    }
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error("The server did not identify itself as Home Assistant.");
    }
    if (body?.message !== connectionPolicy.expectedApiMessage) {
      throw new Error("The server did not identify itself as Home Assistant.");
    }
    return { url: normalizedUrl, token: normalizedToken };
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("Home Assistant connection timed out.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* Authenticated fetch against the configured HA with a hard timeout, shared
   by every API helper below. Resolves with the parsed JSON body. */
async function haFetch(path, options = {}) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const { timeoutMs = connectionPolicy.timeoutMs, ...fetchOptions } = options;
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

/* Read an entity from a pre-fetched states map (fetchStatesMap), falling back
   to a live GET — lets a whole screen refresh from one /api/states call. A map
   that lacks the entity rejects, so callers' catch-and-keep behaviour is the
   same on both paths. When the latest /api/states refresh failed, HA is
   presumed unreachable and the per-entity fallback rejects too, so a failed
   poll doesn't fan out into one GET per element; callers keep their values. */
export function stateOf(entityId, map) {
  if (map) {
    const state = map[entityId];
    return state ? Promise.resolve(state) : Promise.reject(new Error(`${entityId} missing`));
  }
  if (statesMapFailedAt && Date.now() - statesMapFailedAt < STATES_FAILURE_MS) {
    return Promise.reject(new Error("Home Assistant states are unavailable."));
  }
  return fetchState(entityId);
}

/* One /api/states call shared by everything that polls in the same window.
   Resolves to a map of entity_id → state object; concurrent callers share the
   in-flight request and the result is reused for a few seconds, so the
   screens' per-entity fan-outs collapse into a single dump per poll. */
const STATES_CACHE_MS = 5000;
const STATES_FAILURE_MS = 60000; // how long a failing dump suppresses per-entity GETs
let statesCache = null; // { expiresAt, promise, map }
let statesMapFailedAt = 0; // when the latest /api/states refresh failed (0 = it didn't)
/* Whether the latest /api/states refresh failed. REST can fail while the
   WebSocket works (CORS only applies to REST), so callers that use the live
   socket as proof of connectivity check this too. */
export function statesRefreshFailing() {
  return statesMapFailedAt !== 0;
}

// A push can arrive while a snapshot is loading or during its reuse window.
// Keep the newer value in both cases, without extending the snapshot's lifetime.
export function recordLiveState(entityId, state) {
  if (statesCache) statesCache.map[entityId] = state;
}

export function expireStatesSnapshot() {
  if (statesCache) statesCache.expiresAt = 0;
}

export function fetchStatesMap() {
  if (statesCache && Date.now() < statesCache.expiresAt) return statesCache.promise;
  const map = {};
  const promise = haFetch("/api/states").then((states) => {
    if (statesCache?.promise !== promise) throw new Error("Home Assistant snapshot superseded.");
    for (const state of states) {
      const pushed = map[state.entity_id];
      if (!pushed || Date.parse(state.last_updated) > Date.parse(pushed.last_updated)) {
        map[state.entity_id] = state;
      }
    }
    if (statesCache.expiresAt !== 0) statesCache.expiresAt = Date.now() + STATES_CACHE_MS;
    return map;
  });
  // A slow request stays shared until it settles, even beyond the reuse window.
  statesCache = { expiresAt: Infinity, promise, map };
  promise.then(
    () => {
      if (statesCache?.promise === promise) statesMapFailedAt = 0;
    },
    () => {
      if (statesCache?.promise !== promise) return; // superseded (e.g. hub switched)
      statesCache = null; // don't cache failures
      // Stamp only the first failure of a run: if the dump keeps failing (e.g.
      // too large to finish in time) per-entity reads resume after the window.
      if (!statesMapFailedAt) statesMapFailedAt = Date.now();
    },
  );
  return promise;
}

function resetStatesCache() {
  statesCache = null;
  statesMapFailedAt = 0;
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
  return haFetch(`/api/config/automation/config/${encodeURIComponent(automationId)}`);
}

/* Create (or overwrite) an automation. POST /api/config/automation/config/<id>
   with the config JSON — HA validates the shape, stores it in
   automations.yaml, and reloads automations automatically. */
export function saveAutomationConfig(automationId, config) {
  return haFetch(`/api/config/automation/config/${encodeURIComponent(automationId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
}

export function deleteAutomationConfig(automationId) {
  return haFetch(`/api/config/automation/config/${encodeURIComponent(automationId)}`, {
    method: "DELETE",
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
export const ACTIVE_STATES = new Set(securityActiveStates);

/* Resolve a home.yaml `value:` path against a fetched state object:
   "state" → entity.state; "attributes.<name>" → entity.attributes[name]. */
export function readValue(stateObj, path = "state") {
  if (path === "state") return stateObj.state;
  if (path === "attributes") return stateObj.attributes;
  if (path.startsWith("attributes.")) {
    return stateObj.attributes?.[path.slice("attributes.".length)];
  }
  return undefined;
}
