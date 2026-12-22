/* Security alerts: a local notification + vibration when something urgent
   happens while the app is running (alarm triggered, a zone opening while
   the system is armed). Purely client-side — events arrive over the live
   WebSocket push, so this covers "the dashboard is open somewhere", not
   server-side push while the app is closed. */

const VIBRATE_PATTERN = [200, 100, 200];

function canNotify() {
  return globalThis.window != null && "Notification" in globalThis.window;
}

/* Ask for notification permission if it hasn't been decided yet. Call from a
   user gesture (arming the alarm) — browsers ignore or penalise unprompted
   permission requests on load. */
export function ensureNotifyPermission() {
  if (!canNotify() || Notification.permission !== "default") return;
  Notification.requestPermission().catch(() => {
    // dismissed / unsupported — alerts just stay vibration-only
  });
}

/* Fire a security alert: vibrate (where supported) and show a notification.
   Android Chrome only allows notifications through the service worker
   registration, so try that first and fall back to the page constructor.
   `subject` names what the alert is about: a repeat for one subject replaces
   its earlier notification (and sounds again, through `renotify`), while
   different subjects never replace each other. */
export async function securityAlert(subject, title, body) {
  try {
    navigator.vibrate?.(VIBRATE_PATTERN);
  } catch {
    // vibration unsupported — fine
  }
  if (!canNotify() || Notification.permission !== "granted") return;
  const options = { body, tag: `security-${subject}`, renotify: true, icon: "/favicon.png" };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.showNotification) {
      registration.showNotification(title, options);
      return;
    }
  } catch {
    // no service worker — fall through
  }
  try {
    new Notification(title, options);
  } catch {
    // constructor not allowed on this platform — vibration already fired
  }
}
