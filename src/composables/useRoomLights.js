import { ref } from "vue";
import { homeTiles } from "../data/homeSpec.js";
import { executeCommand, stateOf } from "../services/homeAssistant.js";

/* "livingroom  floor lamps" → "Livingroom Floor Lamps" — light names come
   from HA friendly names, which are inconsistently cased and spaced. */
function titleCase(text) {
  return String(text)
    .replaceAll(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// Keep shared controls labelled consistently with Home, including before HA connects.
function lightName(entity, friendlyName) {
  const tile = homeTiles.find((item) => item.entity === entity);
  return tile?.name ?? titleCase(friendlyName ?? entity.split(".")[1].replaceAll("_", " "));
}

/* Icon per secondary light, guessed from its entity id. */
function lightIcon(entityId) {
  if (/lamp/i.test(entityId)) return "floor_lamp";
  if (/strip|backlight|gradient/i.test(entityId)) return "fluorescent";
  return "lightbulb";
}

/* State and commands for a room's secondary lights (rooms.yaml
   secondary_lights): per-light toggle, brightness bar (drag or arrow keys)
   and, for colour-capable lights, a colour wheel + presets. Writes are
   optimistic through the view's versioned `runOptimisticCommand`; a poll or
   push within `guardMs` of a local edit is ignored so it can't snap a light
   back mid-write. Rendered by components/RoomLightsGroup.jsx. */
export function useRoomLights({ room, runOptimisticCommand, startDrag, guardMs }) {
  const secLights = ref(
    room.value.secondaryLights.map((entity) => ({
      entity,
      name: lightName(entity),
      icon: lightIcon(entity),
      on: false,
      pct: 0,
      supportsColor: false,
      hsColor: null,
    })),
  );
  const lightEditedAt = {}; // entity → timestamp of the last local toggle

  const activeColorPicker = ref(null);
  const toggleColorPicker = (entityId) => {
    activeColorPicker.value = activeColorPicker.value === entityId ? null : entityId;
  };

  const colorPresets = [
    { name: "Red", hs: [0, 100] },
    { name: "Orange", hs: [30, 100] },
    { name: "Yellow", hs: [60, 100] },
    { name: "Green", hs: [120, 100] },
    { name: "Cyan", hs: [180, 100] },
    { name: "Blue", hs: [240, 100] },
    { name: "Purple", hs: [280, 100] },
    { name: "Warm White", hs: [30, 20] },
  ];

  const getColorWheelHandleStyle = (light) => {
    if (!light.hsColor) return { left: "50%", top: "50%" };
    const [h, s] = light.hsColor;
    const angle = h - 90;
    const angleRad = angle * (Math.PI / 180);
    // percentages of the wheel, so the handle tracks whatever size CSS gives it
    const distance = (s / 100) * 50;
    const x = 50 + distance * Math.cos(angleRad);
    const y = 50 + distance * Math.sin(angleRad);
    return { left: `${x}%`, top: `${y}%` };
  };

  const onColorWheelPointer = (light, event) => {
    const previous = light.hsColor ? [...light.hsColor] : null;
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    const radius = rect.width / 2;

    const apply = (clientX, clientY) => {
      const x = clientX - (rect.left + radius);
      const y = clientY - (rect.top + radius);

      const distance = Math.sqrt(x * x + y * y);
      const s = Math.min(1, distance / radius) * 100;

      let angle = Math.atan2(y, x) * (180 / Math.PI);
      let h = (angle + 90 + 360) % 360;

      const hRounded = Math.round(h);
      const sRounded = Math.round(s);

      light.hsColor = [hRounded, sRounded];
      lightEditedAt[light.entity] = Date.now();
    };

    const commit = () => {
      const hsColor = light.hsColor;
      runOptimisticCommand({
        keys: [light.entity],
        execute: () =>
          executeCommand({
            domain: "light",
            service: "turn_on",
            data: { entity_id: light.entity, hs_color: hsColor },
            label: `Set ${light.name} colour`,
          }),
        rollback: () => {
          light.hsColor = previous;
        },
        cancellationMessage: `${light.name} colour command cancelled.`,
        failureMessage: `${light.name} colour command failed.`,
      });
    };

    const started = startDrag(event, {
      move: (e) => apply(e.clientX, e.clientY),
      end: commit,
      cancel: () => {
        light.hsColor = previous;
      },
    });
    if (started) apply(event.clientX, event.clientY);
  };

  const setPresetColor = (light, hs) => {
    const previous = light.hsColor ? [...light.hsColor] : null;
    light.hsColor = hs;
    lightEditedAt[light.entity] = Date.now();
    runOptimisticCommand({
      keys: [light.entity],
      execute: () =>
        executeCommand({
          domain: "light",
          service: "turn_on",
          data: { entity_id: light.entity, hs_color: hs },
          label: `Set ${light.name} colour`,
        }),
      rollback: () => {
        light.hsColor = previous;
      },
      cancellationMessage: `${light.name} colour command cancelled.`,
      failureMessage: `${light.name} colour command failed.`,
    });
  };

  const refreshSecondary = (map) => {
    for (const light of secLights.value) {
      if (map && !map[light.entity]) continue;
      stateOf(light.entity, map)
        .then((state) => {
          if (state.attributes?.friendly_name)
            light.name = lightName(light.entity, state.attributes.friendly_name);
          if (Date.now() - (lightEditedAt[light.entity] ?? 0) < guardMs) return;
          light.on = state.state === "on";
          const brightness = Number(state.attributes?.brightness);
          light.pct = light.on
            ? Number.isFinite(brightness)
              ? Math.max(1, Math.round((brightness / 255) * 100))
              : 100
            : 0;

          const modes = state.attributes?.supported_color_modes ?? [];
          light.supportsColor = modes.some((m) => ["hs", "rgb", "xy", "rgbw", "rgbww"].includes(m));
          if (light.supportsColor) {
            light.hsColor = state.attributes?.hs_color ?? null;
          }
        })
        .catch(() => {
          // not connected / offline — keep current values
        });
    }
  };

  /* Drag (or arrow-key) a light row's bar to set its brightness. The bar
     previews locally while dragging; HA is written on release, same as the
     Home quick-control tiles. */
  const secondaryPreviews = {};
  const previewSecondary = (light, pct) => {
    secondaryPreviews[light.entity] ??= { on: light.on, pct: light.pct };
    light.pct = Math.min(100, Math.max(0, Math.round(pct)));
    light.on = light.pct > 0;
    lightEditedAt[light.entity] = Date.now();
  };
  const commitSecondary = (light) => {
    const previous = secondaryPreviews[light.entity] ?? { on: light.on, pct: light.pct };
    delete secondaryPreviews[light.entity];
    lightEditedAt[light.entity] = Date.now();
    const pct = light.pct;
    runOptimisticCommand({
      keys: [light.entity],
      execute: () =>
        executeCommand({
          domain: "light",
          service: pct > 0 ? "turn_on" : "turn_off",
          data:
            pct > 0
              ? { entity_id: light.entity, brightness_pct: pct }
              : { entity_id: light.entity },
          label: `Set ${light.name} brightness`,
        }),
      rollback: () => {
        light.on = previous.on;
        light.pct = previous.pct;
      },
      cancellationMessage: `${light.name} brightness command cancelled.`,
      failureMessage: `${light.name} brightness command failed.`,
    });
  };
  const cancelSecondary = (light) => {
    const previous = secondaryPreviews[light.entity];
    delete secondaryPreviews[light.entity];
    if (!previous) return;
    light.on = previous.on;
    light.pct = previous.pct;
    lightEditedAt[light.entity] = 0;
  };
  const onLightBar = (light) => (event) => {
    const el = event.currentTarget;
    const apply = (clientX) => {
      const rect = el.getBoundingClientRect();
      const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
      previewSecondary(light, ratio * 100);
    };
    const started = startDrag(event, {
      move: (e) => apply(e.clientX),
      end: () => commitSecondary(light),
      cancel: () => cancelSecondary(light),
    });
    if (started) apply(event.clientX);
  };
  const onLightKey = (light) => (event) => {
    const delta =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? 5
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -5
          : 0;
    if (!delta) return;
    event.preventDefault();
    previewSecondary(light, light.pct + delta);
    commitSecondary(light);
  };

  /* Tap a light row to toggle it, optimistically. */
  const toggleSecondary = (light) => {
    const previous = { on: light.on, pct: light.pct };
    light.on = !light.on;
    if (!light.on) light.pct = 0;
    lightEditedAt[light.entity] = Date.now();
    const on = light.on;
    runOptimisticCommand({
      keys: [light.entity],
      execute: () =>
        executeCommand({
          domain: "light",
          service: on ? "turn_on" : "turn_off",
          data: { entity_id: light.entity },
          label: `${on ? "Turn on" : "Turn off"} ${light.name}`,
        }),
      rollback: () => {
        light.on = previous.on;
        light.pct = previous.pct;
      },
      cancellationMessage: `${light.name} command cancelled.`,
      failureMessage: `${light.name} command failed.`,
    });
  };

  return {
    secLights,
    lightEditedAt,
    refreshSecondary,
    toggleSecondary,
    onLightBar,
    onLightKey,
    activeColorPicker,
    toggleColorPicker,
    colorPresets,
    getColorWheelHandleStyle,
    onColorWheelPointer,
    setPresetColor,
  };
}
