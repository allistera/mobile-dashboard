/* Minimal Home Assistant REST client for the dashboard.

   The Hubs screen persists a verified connection (base URL + long-lived access
   token) to localStorage; this module reads it back and fetches live entity
   state so views can show real device values instead of design placeholders. */

const STORAGE_KEY = "homeAssistant";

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

/* Fetch a single entity's state object from the REST API.
   GET /api/states/<entity_id> → { state, attributes, last_changed, ... }. */
export async function fetchState(entityId) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const response = await fetch(`${config.url}/api/states/${entityId}`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!response.ok) {
    throw new Error(`Home Assistant returned ${response.status} for ${entityId}.`);
  }
  return response.json();
}

/* Call a Home Assistant service to change device state.
   POST /api/services/<domain>/<service> with a JSON body (entity_id + data). */
export async function callService(domain, service, data) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const response = await fetch(`${config.url}/api/services/${domain}/${service}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    throw new Error(`Home Assistant returned ${response.status} for ${domain}.${service}.`);
  }
  return response.json();
}

/* Run a batch of WebSocket API commands over one short-lived connection and
   resolve with their results in order. Needed for registry data (categories,
   labels, …) that the REST API does not expose. */
export function wsCommands(commands) {
  const config = getConfig();
  if (!config) return Promise.reject(new Error("Home Assistant is not connected."));

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${config.url.replace(/^http/, "ws")}/api/websocket`);
    const results = Array.from({ length: commands.length });
    let pending = commands.length;
    const timer = setTimeout(() => fail("Home Assistant WebSocket timed out."), 10000);
    function fail(message) {
      clearTimeout(timer);
      ws.close();
      reject(new Error(message));
    }
    ws.onerror = () => fail("Could not reach the Home Assistant WebSocket.");
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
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
        if (pending === 0) {
          clearTimeout(timer);
          ws.close();
          resolve(results);
        }
      }
    };
  });
}

/* Fetch every entity state in one call. GET /api/states → [{ entity_id,
   state, attributes, … }]. Callers filter to the domain they need (there is
   no server-side domain filter on this endpoint). */
export async function fetchAllStates() {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const response = await fetch(`${config.url}/api/states`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!response.ok) {
    throw new Error(`Home Assistant returned ${response.status} for states.`);
  }
  return response.json();
}

/* Fetch one automation's full config (triggers/conditions/actions) by its
   automation id (the state's attributes.id, not the entity_id). 404s for
   YAML-defined automations the config API can't see. */
export async function fetchAutomationConfig(automationId) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const response = await fetch(`${config.url}/api/config/automation/config/${automationId}`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!response.ok) {
    throw new Error(`Home Assistant returned ${response.status} for the automation config.`);
  }
  return response.json();
}

/* Fetch the logbook: every individual event (state change, automation
   trigger, …) Home Assistant recorded since `startIso`, oldest first.
   GET /api/logbook/<start> → [{ when, name, message, entity_id, state,
   domain, … }]. */
export async function fetchLogbook(startIso) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const response = await fetch(`${config.url}/api/logbook/${startIso}`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!response.ok) {
    throw new Error(`Home Assistant returned ${response.status} for the logbook.`);
  }
  return response.json();
}

/* Fetch recent state changes for a set of entities.
   GET /api/history/period/<start>?filter_entity_id=a,b,c — returns one array
   of state points per entity. minimal_response trims points to
   { state, last_changed } (only each array's first point carries entity_id),
   and the first point per entity is the state AT the window start, not a
   change within it — callers should filter on the timestamp. */
export async function fetchHistory(entityIds, startIso) {
  const config = getConfig();
  if (!config) throw new Error("Home Assistant is not connected.");

  const params = new URLSearchParams({
    filter_entity_id: entityIds.join(","),
    minimal_response: "",
    no_attributes: "",
  });
  const response = await fetch(`${config.url}/api/history/period/${startIso}?${params}`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!response.ok) {
    throw new Error(`Home Assistant returned ${response.status} for history.`);
  }
  return response.json();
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

/* Resolve a home.yaml `value:` path against a fetched state object:
   "state" → entity.state; "attributes.<name>" → entity.attributes[name]. */
export function readValue(stateObj, path = "state") {
  if (path === "state") return stateObj.state;
  if (path.startsWith("attributes.")) {
    return stateObj.attributes?.[path.slice("attributes.".length)];
  }
  return undefined;
}
