# Home Assistant state mappings

One YAML file per app page. Each file lists the UI elements that need a Home
Assistant **state** (or attribute) to display a real value, so they can later be
wired to live data instead of the current hard-coded design values.

These files are **descriptive only** — nothing imports them yet. They are the
spec for a future wiring step.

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
  notes: ...                       # optional clarification
```

- `value: state` — read `entity.state` directly (e.g. `on`/`off`, `locked`,
  `playing`, `armed_away`).
- `value: attributes.<name>` — read a state attribute
  (e.g. `attributes.current_temperature`, `attributes.brightness`).
- `value: derived` — computed from one or more entities; `derive:` explains how
  (e.g. "count of `light.*` in the area whose state is `on`"). `entities:` lists
  the inputs.

- `display: false` — hide this element in the UI (default when omitted is
  `true`). For the home "Running now" rows this is honoured at runtime (mirrored
  in `src/stores/dashboard.js` → `display`); a row hides entirely once all of
  its fields are hidden.

`entity` / `entities` values are **placeholders** — set them to your own
entity_ids when wiring.
