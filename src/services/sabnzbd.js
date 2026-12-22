/* SABnzbd connection and download queue. Calls are form POSTs so the API key
   stays out of URLs; SABnzbd allows any origin but answers no preflight, which
   a form POST doesn't need. */
import { createConnection } from "./connection.js";

const API_PATH = "/api";
const form = (fields) => new URLSearchParams({ ...fields, output: "json" });

export const sabnzbdConnection = createConnection({
  name: "SABnzbd",
  storageKey: "sabnzbd",
  probe: {
    path: API_PATH,
    form: (key) => form({ mode: "auth", key }),
    identify: (body) => body?.auth === "apikey",
    // the NZB key can only add downloads, not read the queue
    rejects: (body) => body?.auth === "badkey" || body?.auth === "nzbkey",
  },
});

const MAX_DOWNLOADS = 5;

/* "12.3 MB/s" from SABnzbd's KB/s figure. */
function formatSpeed(kbPerSecond) {
  return kbPerSecond >= 1024
    ? `${(kbPerSecond / 1024).toFixed(1)} MB/s`
    : `${Math.round(kbPerSecond)} KB/s`;
}

/* "1h 5m" from SABnzbd's [D:]H:MM:SS, or "" when it has no estimate (it sends
   0:00:00 while paused or stalled). */
export function formatTimeLeft(value) {
  const parts = String(value ?? "")
    .split(":")
    .map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return "";
  const [seconds, minutes, hours, days = 0] = parts.reverse();
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m`;
  return seconds ? "under 1m" : "";
}

/* What SABnzbd is downloading: overall speed and time left (it reports speed
   for the whole queue only), plus the first few downloads. */
export async function fetchDownloads() {
  const body = await sabnzbdConnection.post(
    API_PATH,
    form({ mode: "queue", limit: MAX_DOWNLOADS, apikey: sabnzbdConnection.get()?.token }),
  );
  const queue = body?.queue;
  if (!Array.isArray(queue?.slots)) throw new Error("SABnzbd sent an unexpected response.");
  return {
    paused: queue.paused === true,
    speed: formatSpeed(Number(queue.kbpersec) || 0),
    timeLeft: formatTimeLeft(queue.timeleft),
    more: Math.max(0, (Number(queue.noofslots) || 0) - queue.slots.length),
    items: queue.slots.map((slot) => ({
      id: slot.nzo_id,
      name: slot.filename,
      percent: Number(slot.percentage) || 0,
      size: slot.size,
      status: slot.status,
      timeLeft: formatTimeLeft(slot.timeleft),
    })),
  };
}
