/* Appearance preference: light | dark | system.
   Stored in localStorage under `theme`. "system" follows the OS
   `prefers-color-scheme` and updates live when the OS mode changes. */

export const THEME_STORAGE_KEY = "theme";
export const THEME_OPTIONS = ["light", "dark", "system"];
export const DEFAULT_THEME = "system";

const DARK_QUERY = "(prefers-color-scheme: dark)";

let mediaQuery = null;
let mediaListener = null;

export function normalizeTheme(value) {
  return THEME_OPTIONS.includes(value) ? value : DEFAULT_THEME;
}

export function getStoredTheme() {
  try {
    return normalizeTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function prefersDarkScheme() {
  const browserWindow = globalThis.window;
  if (!(browserWindow?.matchMedia instanceof Function)) return false;
  return browserWindow.matchMedia(DARK_QUERY).matches;
}

/** Resolve preference to the effective visual mode: "light" | "dark". */
export function resolveTheme(preference = getStoredTheme()) {
  const theme = normalizeTheme(preference);
  if (theme === "system") {
    return prefersDarkScheme() ? "dark" : "light";
  }
  return theme;
}

const THEME_COLORS = {
  light: "#fffdfa",
  dark: "#141923",
};

export function applyResolvedTheme(resolved) {
  if (!globalThis.document) return resolved;
  const mode = resolved === "dark" ? "dark" : "light";
  document.body.classList.toggle("dark-mode", mode === "dark");
  document.body.classList.toggle("light-mode", mode === "light");
  const meta = document.querySelector?.('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLORS[mode]);
  return mode;
}

function detachSystemListener() {
  if (!mediaQuery || !mediaListener) return;
  if (mediaQuery.removeEventListener instanceof Function) {
    mediaQuery.removeEventListener("change", mediaListener);
  } else if (mediaQuery.removeListener instanceof Function) {
    // Safari < 14
    mediaQuery.removeListener(mediaListener);
  }
  mediaListener = null;
  mediaQuery = null;
}

function attachSystemListener() {
  const browserWindow = globalThis.window;
  if (!(browserWindow?.matchMedia instanceof Function)) return;

  const next = browserWindow.matchMedia(DARK_QUERY);
  if (mediaQuery === next && mediaListener) return;

  detachSystemListener();
  mediaQuery = next;
  mediaListener = () => {
    if (getStoredTheme() === "system") {
      applyResolvedTheme(resolveTheme("system"));
    }
  };

  if (mediaQuery.addEventListener instanceof Function) {
    mediaQuery.addEventListener("change", mediaListener);
  } else if (mediaQuery.addListener instanceof Function) {
    // Safari < 14
    mediaQuery.addListener(mediaListener);
  }
}

/** Apply preference to the document and keep system mode in sync with the OS. */
export function applyTheme(preference = getStoredTheme()) {
  const theme = normalizeTheme(preference);
  const resolved = resolveTheme(theme);
  applyResolvedTheme(resolved);

  if (theme === "system") {
    attachSystemListener();
  } else {
    detachSystemListener();
  }

  return { preference: theme, resolved };
}

/** Persist preference and apply it. */
export function setTheme(preference) {
  const theme = normalizeTheme(preference);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // private mode / quota — still apply in-session
  }
  return applyTheme(theme);
}

/** Boot helper: read storage, apply classes, wire system listener if needed. */
export function initTheme() {
  return applyTheme(getStoredTheme());
}
