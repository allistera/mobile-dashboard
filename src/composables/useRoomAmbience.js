import { ref } from "vue";
import { moodScenes, warmthKelvin } from "../data/roomDetailSpec.js";
import { executeCommand, stateOf } from "../services/homeAssistant.js";

/* The bucket whose kelvin is nearest `kelvin` (e.g. 3100K → "Warm"). */
export function nearestWarmth(kelvin, buckets = warmthKelvin) {
  let best = null;
  for (const [option, value] of Object.entries(buckets)) {
    if (best === null || Math.abs(value - kelvin) < Math.abs(buckets[best] - kelvin)) {
      best = option;
    }
  }
  return best;
}

/* The first of a mood's scene names that the room's scene select offers. */
export function sceneForMood(mood, options, scenes = moodScenes) {
  return (scenes[mood] ?? []).find((name) => options.includes(name)) ?? null;
}

/* Warmth (primary light colour temperature) and Moods (the room's Hue scene
   select) for the room detail screen. Wiring comes from rooms.yaml
   (primary_light, scene_select) and room-detail.yaml (kelvin buckets, mood
   scene names). Writes are optimistic through the view's versioned
   `runOptimisticCommand`; polls within `guardMs` of a local edit are ignored. */
export function useRoomAmbience({ room, runOptimisticCommand, guardMs }) {
  const warmth = ref(null); // "Warm" | "Neutral" | "Cool" | null (off / unknown)
  const warmthSupported = ref(false);
  let kelvinRange = { min: 0, max: Infinity };
  let warmthEditedAt = 0;

  const mood = ref(null);
  const sceneOptions = ref([]); // scene names the room's select offers
  let moodEditedAt = 0;

  const refreshAmbience = async (map) => {
    const { primaryLight, sceneSelect } = room.value;
    if (primaryLight && (!map || map[primaryLight])) {
      try {
        const state = await stateOf(primaryLight, map);
        const attrs = state.attributes ?? {};
        warmthSupported.value = (attrs.supported_color_modes ?? []).includes("color_temp");
        kelvinRange = {
          min: Number(attrs.min_color_temp_kelvin) || 0,
          max: Number(attrs.max_color_temp_kelvin) || Infinity,
        };
        if (Date.now() - warmthEditedAt >= guardMs) {
          const kelvin = Number(attrs.color_temp_kelvin);
          warmth.value =
            state.state === "on" && Number.isFinite(kelvin) && kelvin > 0
              ? nearestWarmth(kelvin)
              : null;
        }
      } catch {
        // not in this map / offline — keep current values
      }
    }
    if (sceneSelect && (!map || map[sceneSelect])) {
      try {
        const state = await stateOf(sceneSelect, map);
        sceneOptions.value = [...(state.attributes?.options ?? [])];
        if (Date.now() - moodEditedAt >= guardMs) {
          const matched = Object.keys(moodScenes).find((id) =>
            moodScenes[id].includes(state.state),
          );
          mood.value = matched ?? null;
        }
      } catch {
        // not in this map / offline — keep current values
      }
    }
  };

  const setWarmth = (option) => {
    const { primaryLight, name } = room.value;
    const target = warmthKelvin[option];
    if (!primaryLight || !warmthSupported.value || !target) return;
    const previous = warmth.value;
    warmth.value = option;
    warmthEditedAt = Date.now();
    const kelvin = Math.round(Math.min(kelvinRange.max, Math.max(kelvinRange.min, target)));
    runOptimisticCommand({
      keys: [`${primaryLight}:warmth`],
      execute: () =>
        executeCommand({
          domain: "light",
          service: "turn_on",
          data: { entity_id: primaryLight, color_temp_kelvin: kelvin },
          label: `Set ${name} warmth to ${option}`,
        }),
      rollback: () => {
        warmth.value = previous;
      },
      cancellationMessage: `${name} warmth command cancelled.`,
      failureMessage: `${name} warmth command failed.`,
    });
  };

  const setMood = (id) => {
    const { sceneSelect, name } = room.value;
    const scene = sceneForMood(id, sceneOptions.value);
    if (!sceneSelect || !scene) return;
    const previous = mood.value;
    mood.value = id;
    moodEditedAt = Date.now();
    runOptimisticCommand({
      keys: [sceneSelect],
      execute: () =>
        executeCommand({
          domain: "select",
          service: "select_option",
          data: { entity_id: sceneSelect, option: scene },
          label: `Set ${name} mood to ${scene}`,
        }),
      rollback: () => {
        mood.value = previous;
      },
      cancellationMessage: `${name} mood command cancelled.`,
      failureMessage: `${name} mood command failed.`,
    });
  };

  const moodAvailable = (id) => sceneForMood(id, sceneOptions.value) !== null;

  return { warmth, warmthSupported, setWarmth, mood, moodAvailable, setMood, refreshAmbience };
}
