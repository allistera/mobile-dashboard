import { executeCommand, wsCommands } from "./homeAssistant.js";

/* media_player supported_features bits (HA MediaPlayerEntityFeature). */
export const MEDIA_FEATURES = {
  PAUSE: 1,
  SEEK: 2,
  VOLUME_SET: 4,
  VOLUME_MUTE: 8,
  PREVIOUS_TRACK: 16,
  NEXT_TRACK: 32,
  TURN_ON: 128,
  TURN_OFF: 256,
  PLAY_MEDIA: 512,
  SELECT_SOURCE: 2048,
  PLAY: 16384,
  SHUFFLE_SET: 32768,
  BROWSE_MEDIA: 131072,
  REPEAT_SET: 262144,
};

export const supportsFeature = (details, flag) =>
  Boolean((details?.supported_features ?? 0) & flag);

/* 125 → "2:05" */
export const formatTime = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/* Repeat button cycle: off → all → one → off (an unknown mode counts as off). */
const REPEAT_ORDER = ["off", "all", "one"];
export const nextRepeat = (mode) =>
  REPEAT_ORDER[(Math.max(0, REPEAT_ORDER.indexOf(mode)) + 1) % REPEAT_ORDER.length];

/* The player's sources to offer: `wanted` (from YAML) in its own order,
   matched case-insensitively and spelled as the player reports them; names
   the player doesn't have are skipped. No list means every source. */
export function filterSources(sourceList = [], wanted = []) {
  if (!wanted.length) return sourceList;
  const byName = new Map(sourceList.map((name) => [name.toLowerCase(), name]));
  return wanted.map((name) => byName.get(name.toLowerCase())).filter(Boolean);
}

/* Live playback position: HA only reports media_position when it changes, so
   add the time since media_position_updated_at while playing. */
export function playbackPosition(details, playing, now = Date.now()) {
  const duration = details.media_duration || 0;
  const updated = Date.parse(details.media_position_updated_at);
  const elapsed = playing && Number.isFinite(updated) ? Math.max(0, (now - updated) / 1000) : 0;
  return {
    duration,
    position: Math.min(duration, Math.max(0, (details.media_position || 0) + elapsed)),
  };
}

/* One level of the player's media library (media_player/browse_media). With
   no content id it returns the root. */
export async function browseMedia(entityId, item = null) {
  const [result] = await wsCommands([
    {
      type: "media_player/browse_media",
      entity_id: entityId,
      ...(item && {
        media_content_id: item.media_content_id,
        media_content_type: item.media_content_type,
      }),
    },
  ]);
  return result;
}

/* Apple TV players (apple_tv integration) come with a remote entity on the
   same device that takes navigation key presses. Resolves to that remote's
   entity id, or null for any other player or when the registry can't be read.
   Uses entity_registry/list_for_display (what HA's own frontend uses), which
   works for non-admin tokens, unlike entity_registry/get. Fetched once per
   session and retried after a failure. */
let displayRegistry = null;
const loadDisplayRegistry = () => {
  displayRegistry ??= wsCommands([{ type: "config/entity_registry/list_for_display" }])
    .then(([result]) => result?.entities ?? [])
    .catch((error) => {
      displayRegistry = null; // retry on the next open
      throw error;
    });
  return displayRegistry;
};

export async function findAppleTvRemote(entityId) {
  try {
    const entities = await loadDisplayRegistry();
    const player = entities.find((entry) => entry.ei === entityId);
    if (player?.pl !== "apple_tv" || !player.di) return null;
    const remote = entities.find(
      (entry) =>
        entry.pl === "apple_tv" && entry.di === player.di && entry.ei.startsWith("remote."),
    );
    return remote?.ei ?? null;
  } catch {
    return null;
  }
}

/* Apple TV remote keys: label → remote.send_command command. */
export const APPLE_TV_KEYS = {
  Up: "up",
  Down: "down",
  Left: "left",
  Right: "right",
  Select: "select",
  Back: "menu",
  Home: "home",
};

export const sendRemoteKey = (remoteId, label) =>
  executeCommand({
    domain: "remote",
    service: "send_command",
    data: { entity_id: remoteId, command: APPLE_TV_KEYS[label] },
    label: `Apple TV remote: ${label}`,
  });
