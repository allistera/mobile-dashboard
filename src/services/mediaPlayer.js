import { wsCommands } from "./homeAssistant.js";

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
