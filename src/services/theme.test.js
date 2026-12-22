import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  applyTheme,
  getStoredTheme,
  initTheme,
  normalizeTheme,
  resolveTheme,
  setTheme,
} from "./theme.js";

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

function mockDocumentBody() {
  const classes = new Set();
  const body = {
    classList: {
      contains: (name) => classes.has(name),
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) {
          classes.add(name);
          return true;
        }
        classes.delete(name);
        return false;
      },
    },
    get className() {
      return [...classes].join(" ");
    },
    set className(value) {
      classes.clear();
      String(value)
        .split(/\s+/)
        .filter(Boolean)
        .forEach((name) => classes.add(name));
    },
  };
  vi.stubGlobal("document", { body });
  return body;
}

function mockMatchMedia(matches) {
  const listeners = new Set();
  const mql = {
    matches,
    media: "(prefers-color-scheme: dark)",
    addEventListener: vi.fn((_type, listener) => listeners.add(listener)),
    removeEventListener: vi.fn((_type, listener) => listeners.delete(listener)),
    _setMatches(next) {
      mql.matches = next;
      for (const listener of listeners) listener({ matches: next });
    },
  };
  const matchMedia = vi.fn(() => mql);
  vi.stubGlobal("matchMedia", matchMedia);
  // theme.js reads window.matchMedia
  vi.stubGlobal("window", { matchMedia });
  return mql;
}

describe("normalizeTheme", () => {
  it("accepts light, dark, and system", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
    expect(normalizeTheme("system")).toBe("system");
  });

  it("falls back to system for unknown or empty values", () => {
    expect(normalizeTheme(null)).toBe(DEFAULT_THEME);
    expect(normalizeTheme("")).toBe(DEFAULT_THEME);
    expect(normalizeTheme("night")).toBe(DEFAULT_THEME);
  });
});

describe("getStoredTheme / setTheme / resolveTheme", () => {
  let storage;
  let body;

  beforeEach(() => {
    storage = memoryStorage();
    body = mockDocumentBody();
    vi.stubGlobal("localStorage", storage);
    mockMatchMedia(false);
  });

  afterEach(() => {
    // detach any system listener left on a prior MQL
    setTheme("light");
    vi.unstubAllGlobals();
  });

  it("defaults to system when nothing is stored", () => {
    expect(getStoredTheme()).toBe("system");
  });

  it("reads a stored light or dark preference", () => {
    storage.setItem(THEME_STORAGE_KEY, "dark");
    expect(getStoredTheme()).toBe("dark");
    storage.setItem(THEME_STORAGE_KEY, "light");
    expect(getStoredTheme()).toBe("light");
  });

  it("resolves system from OS preference", () => {
    mockMatchMedia(true);
    expect(resolveTheme("system")).toBe("dark");
    mockMatchMedia(false);
    expect(resolveTheme("system")).toBe("light");
  });

  it("resolves explicit light/dark regardless of OS", () => {
    mockMatchMedia(true);
    expect(resolveTheme("light")).toBe("light");
    mockMatchMedia(false);
    expect(resolveTheme("dark")).toBe("dark");
  });

  it("setTheme persists and applies dark-mode class", () => {
    setTheme("dark");
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(body.classList.contains("dark-mode")).toBe(true);
    expect(body.classList.contains("light-mode")).toBe(false);
  });

  it("setTheme light removes dark-mode", () => {
    body.classList.add("dark-mode");
    setTheme("light");
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(body.classList.contains("dark-mode")).toBe(false);
    expect(body.classList.contains("light-mode")).toBe(true);
  });

  it("setTheme system follows OS and stores system", () => {
    mockMatchMedia(true);
    setTheme("system");
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("system");
    expect(body.classList.contains("dark-mode")).toBe(true);
  });

  it("initTheme applies stored preference at boot", () => {
    storage.setItem(THEME_STORAGE_KEY, "dark");
    const result = initTheme();
    expect(result.preference).toBe("dark");
    expect(result.resolved).toBe("dark");
    expect(body.classList.contains("dark-mode")).toBe(true);
  });

  it("system mode updates when OS preference changes", () => {
    const mql = mockMatchMedia(false);
    setTheme("system");
    expect(body.classList.contains("light-mode")).toBe(true);

    mql._setMatches(true);
    expect(body.classList.contains("dark-mode")).toBe(true);
    expect(body.classList.contains("light-mode")).toBe(false);
  });

  it("does not attach an OS listener when preference is explicit dark", () => {
    const mql = mockMatchMedia(false);
    setTheme("dark");
    expect(body.classList.contains("dark-mode")).toBe(true);
    expect(mql.addEventListener).not.toHaveBeenCalled();
  });

  it("applyTheme returns preference and resolved mode", () => {
    mockMatchMedia(true);
    const result = applyTheme("system");
    expect(result).toEqual({ preference: "system", resolved: "dark" });
  });

  it("updates meta theme-color when present", () => {
    const attrs = new Map();
    const meta = { setAttribute: (name, value) => attrs.set(name, value) };
    vi.stubGlobal("document", { body, querySelector: () => meta });
    setTheme("dark");
    expect(attrs.get("content")).toBe("#141923");
    setTheme("light");
    expect(attrs.get("content")).toBe("#fffdfa");
  });
});
