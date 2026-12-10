import { ref } from "vue";

/* Service-worker update flow. A new deploy no longer reloads the app on its
   own (that could throw away a half-typed automation or an open camera);
   instead the shell shows a banner and the user reloads when ready. Kept free
   of the `virtual:pwa-register` import so it can be unit-tested; main.js
   wires registerSW's callbacks to these functions. */

export const UPDATE_CHECK_MS = 60 * 60 * 1000;

export const updateAvailable = ref(false);
let activate = null;

/* registerSW's onNeedRefresh: `apply` activates the waiting worker and reloads. */
export function offerUpdate(apply) {
  activate = apply;
  updateAvailable.value = true;
}

export function applyUpdate() {
  updateAvailable.value = false;
  activate?.();
}

export function dismissUpdate() {
  updateAvailable.value = false;
}

/* An installed PWA can stay open for days, and browsers only re-check the
   service worker on navigation, so poll for a new deploy hourly while the app
   is visible and online. Returns a stop function. */
export function scheduleUpdateChecks(registration, intervalMs = UPDATE_CHECK_MS) {
  if (!registration) return () => {};
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    registration.update().catch(() => {
      // offline or a transient server error; the next tick retries
    });
  }, intervalMs);
  return () => clearInterval(timer);
}
