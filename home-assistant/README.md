# Home Assistant state mappings

One YAML file per app page. These files are the dashboard's runtime source of
truth for Home Assistant entities, UI catalogues, and local security policy.
Vite loads them at build time; `src/data/*Spec.js` normalizes their values for
the views, store, and services.

## File per page

| File               | Route        | Component            |
| ------------------ | ------------ | -------------------- |
| `home.yaml`        | `/`          | `HomeView.jsx`       |
| `rooms.yaml`       | `/rooms`     | `RoomsView.jsx`      |
| `room-detail.yaml` | `/rooms/:id` | `RoomDetailView.jsx` |
| `security.yaml`    | `/security`  | `SecurityView.jsx`   |
| `unraid.yaml`      | `/unraid`    | `UnraidView.jsx`     |
| `profile.yaml`     | `/profile`   | `ProfileView.jsx`    |
| `hubs.yaml`        | `/hubs`      | `HubsView.jsx`       |

`room-detail.yaml` is the schema/documentation companion for the detail page;
the runtime list of rooms and their per-device data lives in `rooms.yaml` so a
room can be added or reordered in one place. “All off” is the detail page's
only bulk header action; moods remain static controls rather than an inert
Scenes shortcut.

Every imported file in this directory is schema-checked by the Vite YAML
transform. Build errors name the file and exact YAML path so invalid IDs,
entity/service references, policy values, or cross-references fail before they
reach the dashboard.

## Element schema

```yaml
- id: climate_current_temp # stable key for this element
  label: Current temperature # what it represents in the UI
  location: climate hero · big number # where it renders on the page
  domain: climate # expected HA entity domain
  entity: climate.living_room # TODO: replace with a real entity_id
  value: attributes.current_temperature # state | attributes.<name> | derived
  unit: "°" # optional display unit / suffix
  display: true # optional; false hides this element in the UI
  brightness: true # optional; light tile renders as a fill bar
  notes: ... # optional clarification
```

- `value: state` — read `entity.state` directly (e.g. `on`/`off`, `locked`,
  `playing`, `armed_away`).
- `value: attributes.<name>` — read a state attribute
  (e.g. `attributes.current_temperature`, `attributes.brightness`).
- `value: derived` — computed from one or more entities; `derive:` explains how
  (e.g. "count of `light.*` in the area whose state is `on`"). `entities:` lists
  the inputs.
- `value: action` — the element triggers a service on tap rather than reading a
  value (see the scene chips below).

- `display: false` — hide this element in the UI (default when omitted is
  `true`). Runtime specs reduce elements to the structures each screen needs.
  Edit the YAML and the change takes effect on rebuild / HMR — no code edit
  needed. A "Running now" row hides entirely once all of its fields are hidden.
- `brightness: true` — for a `light` tile, show a draggable fill bar that sets
  the light's brightness % while it's on (drag/click writes `brightness_pct` to
  HA), plus an on/off toggle switch (shown alone while the light is off).
  Honoured at runtime via `src/data/homeSpec.js` → the dashboard store.

## Scene chips (`chips:`)

`home.yaml` also has a top-level **`chips:`** list (separate from `elements:`)
that drives the top chip row, rendered dynamically — add/remove/reorder chips
here and the row follows. Each chip:

```yaml
chips:
  - id: scene_home # stable key
    label: Home # button text
    icon: home # material-symbol name
    domain: scene # scene | script
    entity: scene.home # the scene/script to run on tap
    value: action
```

- `domain: scene` — tap runs `scene.turn_on`; the chip becomes the selected
  (highlighted) scene and stays highlighted until another scene is picked.
- `domain: script` — tap runs `script.turn_on`; the chip stays highlighted while
  the script entity is `on`, then clears when it finishes. Tapping the chip again
  while it's still running stops the script (`script.turn_off`).

Wired in `src/data/homeSpec.js` (`homeChips`) → `src/stores/dashboard.js`
(`activateScene` / `watchScript`); rendered by `HomeView`.

## Runtime policies

- `home.yaml` contains the home climate/media entity mappings as well as
  the chip and tile catalogues.
- `security.yaml` contains alarm modes, active-state semantics, camera actions,
  confirmation rules, command-audit limits, and background-notification sync
  policy. The same per-zone active states drive the UI, activity, browser alerts,
  and generated Home Assistant triggers. Sync also removes previously tracked
  automations for YAML zones that were renamed or deleted. The UI must not
  duplicate those lists in JSX.
- `profile.yaml` contains the automation allowlists enforced after an AI agent
  returns JSON. Prompt instructions are guidance; this local validation is the
  save boundary.
- `hubs.yaml` contains allowed protocols, request timeout, expected API response,
  and whether credentials may persist beyond the browser session.

Connection tokens are session-only by default. Selecting “Keep me connected”
opts into local storage only when `hubs.yaml` permits it, and Disconnect removes
either copy. Sensitive commands named in `security.yaml` require confirmation;
all dashboard commands are recorded in the local Events command audit.

Set `entity` / `entities` to ids that exist in your Home Assistant instance.
Until Home Assistant reports a value the UI shows it as unknown rather than
filling in an example. Commands are only sent when a verified connection is
configured. Live updates are requested for exactly the entities named in these
files (`src/data/liveEntities.js`).
