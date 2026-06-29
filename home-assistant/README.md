# Home Assistant state mappings

One YAML file per app page. Each file lists the UI elements that need a Home
Assistant **state** (or attribute) to display a real value, so they can later be
wired to live data instead of the current hard-coded design values.

These files are mostly **descriptive** — they document which entity/value backs
each element so it can be wired to live data. One part is already consumed at
runtime: `home.yaml` is imported (via a Vite YAML loader) to drive each
element's `display` flag — see below.

## File per page

| File                  | Route        | Component            |
| --------------------- | ------------ | -------------------- |
| `home.yaml`           | `/`          | `HomeView.jsx`       |
| `rooms.yaml`          | `/rooms`     | `RoomsView.jsx`      |
| `room-detail.yaml`    | `/rooms/:id` | `RoomDetailView.jsx` |
| `security.yaml`       | `/security`  | `SecurityView.jsx`   |
| `profile.yaml`        | `/profile`   | `ProfileView.jsx`    |
| `hubs.yaml`           | `/hubs`      | `HubsView.jsx`       |

## Element schema

```yaml
- id: climate_current_temp        # stable key for this element
  label: Current temperature       # what it represents in the UI
  location: climate hero · big number   # where it renders on the page
  domain: climate                  # expected HA entity domain
  entity: climate.living_room      # TODO: replace with a real entity_id
  value: attributes.current_temperature  # state | attributes.<name> | derived
  unit: "°"                        # optional display unit / suffix
  display: true                    # optional; false hides this element in the UI
  brightness: true                 # optional; light tile renders as a fill bar
  notes: ...                       # optional clarification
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
  `true`). For `home.yaml` this is honoured at runtime: the spec is imported and
  reduced to an id → boolean map in `src/data/homeSpec.js`, which seeds the
  dashboard store. Edit the YAML and the change takes effect on rebuild / HMR —
  no code edit needed. A "Running now" row hides entirely once all of its fields
  are hidden.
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
  - id: scene_home      # stable key
    label: Home         # button text
    icon: home          # material-symbol name
    domain: scene       # scene | script
    entity: scene.home  # the scene/script to run on tap
    value: action
```

- `domain: scene` — tap runs `scene.turn_on`; the chip becomes the selected
  (highlighted) scene and stays highlighted until another scene is picked.
- `domain: script` — tap runs `script.turn_on`; the chip stays highlighted while
  the script entity is `on`, then clears when it finishes. Tapping the chip again
  while it's still running stops the script (`script.turn_off`).

Wired in `src/data/homeSpec.js` (`homeChips`) → `src/stores/dashboard.js`
(`activateScene` / `watchScript`); rendered by `HomeView`.

`entity` / `entities` values are **placeholders** — set them to your own
entity_ids when wiring.
