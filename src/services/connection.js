/* Credential lifecycle shared by every integration that is configured with a
   base URL + API token (Home Assistant, Seerr): validate, verify against the
   live server, then store for the session or, by opt-in, on the device. */
import { connectionPolicy } from "../data/hubsSpec.js";

export function browserStorage(name) {
  try {
    return globalThis[name] ?? null;
  } catch {
    return null;
  }
}

/* `probe` describes the request that proves the credentials work:
     path      → authenticated GET endpoint, relative to the base URL
     headers   → token => auth headers
     identify  → body => whether the response came from this kind of server */
export function createConnection({ name, storageKey, probe }) {
  function normalizeUrl(value) {
    const input = String(value ?? "").trim();
    if (!input) throw new Error(`Enter a ${name} URL.`);
    let parsed;
    try {
      parsed = new URL(input);
    } catch {
      throw new Error(`Enter a valid ${name} URL.`);
    }
    if (!connectionPolicy.allowedProtocols.includes(parsed.protocol)) {
      throw new Error(`Use an http or https ${name} URL.`);
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error(`Use the ${name} base URL without credentials, a query, or a fragment.`);
    }
    return parsed.href.replace(/\/+$/, "");
  }

  function normalizeToken(value) {
    const token = String(value ?? "").trim();
    if (!token) throw new Error(`Enter a ${name} API token.`);
    return token;
  }

  function read(storage, persistent) {
    try {
      const stored = JSON.parse(storage?.getItem(storageKey) ?? "{}");
      return {
        url: normalizeUrl(stored.url),
        token: normalizeToken(stored.token),
        persistent,
      };
    } catch {
      return null;
    }
  }

  /* The saved connection, or null when nothing is configured yet. */
  function get() {
    return (
      read(browserStorage("sessionStorage"), false) ?? read(browserStorage("localStorage"), true)
    );
  }

  function clear() {
    browserStorage("sessionStorage")?.removeItem(storageKey);
    browserStorage("localStorage")?.removeItem(storageKey);
  }

  function save(config, options = {}) {
    const url = normalizeUrl(config?.url);
    const token = normalizeToken(config?.token);
    const requestedPersistent =
      options.persist ?? connectionPolicy.defaultCredentialStorage === "persistent";
    const persist = connectionPolicy.allowPersistentCredentials && requestedPersistent;
    clear();
    const storage = browserStorage(persist ? "localStorage" : "sessionStorage");
    if (!storage) throw new Error("Browser storage is unavailable.");
    storage.setItem(storageKey, JSON.stringify({ url, token }));
    return { url, token, persistent: persist };
  }

  /* Authenticated request with a hard timeout; resolves with the parsed JSON
     body, or null when the response isn't JSON. Passing `payload` POSTs it. */
  async function request({ url, token }, path, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), connectionPolicy.timeoutMs);
    try {
      const response = await fetch(`${url}${path}`, {
        ...(payload
          ? {
              method: "POST",
              headers: { ...probe.headers(token), "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }
          : { headers: probe.headers(token) }),
        signal: controller.signal,
      });
      if (payload && !response.ok) {
        // a refused write says why (quota, permission, duplicate)
        const refusal = await response.json().catch(() => null);
        if (refusal?.message) throw new Error(refusal.message);
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error("Connection refused — the API token was rejected.");
      }
      if (!response.ok) {
        throw new Error(`${name} responded with status ${response.status}.`);
      }
      return await response.json().catch((err) => {
        if (err?.name === "AbortError") throw err;
        return null;
      });
    } catch (err) {
      if (err?.name === "AbortError") throw new Error(`${name} connection timed out.`);
      // A failed fetch (bad URL, host down, CORS, mixed content) rejects as a
      // TypeError with no useful status, so give an actionable message.
      if (err instanceof TypeError) {
        throw new Error(
          `Could not reach ${name}. Check the URL is correct, reachable, and allows this origin (CORS).`,
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function verify(config) {
    const url = normalizeUrl(config?.url);
    const token = normalizeToken(config?.token);
    if (globalThis.location?.protocol === "https:" && url.startsWith("http://")) {
      throw new Error(`This https site requires an https ${name} URL.`);
    }
    if (!probe.identify(await request({ url, token }, probe.path))) {
      throw new Error(`The server did not identify itself as ${name}.`);
    }
    return { url, token };
  }

  /* GET from the saved connection. */
  async function fetchJson(path) {
    const config = get();
    if (!config) throw new Error(`${name} is not connected.`);
    return request(config, path);
  }

  /* POST JSON to the saved connection. */
  async function postJson(path, payload) {
    const config = get();
    if (!config) throw new Error(`${name} is not connected.`);
    return request(config, path, payload);
  }

  return { normalizeUrl, get, save, clear, verify, fetchJson, postJson };
}
