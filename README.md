# Home Dashboard

A dependency-free, single-page mobile web app implementing the **Home Dashboard.dc.html**
[Claude Design](https://claude.ai/design/p/06ddae97-4bed-43a0-8dea-93db4d3d6dd3) project —
a smart-home control surface.

## Screens

The design ships four artboards, reconstructed here as navigable screens inside one phone frame:

- **Home** — greeting + avatar, scene chips (Home / Night / Movie / Away), a heating climate
  hero with a working ± stepper, a "Running now" list (media + front-door lock), and a grid of
  quick-control tiles with live toggles.
- **Rooms** — room count header, filter chips (All / Active / Favorites), and a 6-room grid.
  Tapping any room opens the room detail.
- **Room detail (Living Room)** — full-bleed hero photo, ambient brightness dial, warmth
  segmented control, mood selector, grouped light/climate/media/shade controls, and an
  "All off / Scenes" action bar. Opened from any room card; back button or `Esc` returns.
- **Security** — armed-status hero with an Off / Home / Away / Night selector, a 4-camera live
  grid, a zones list, and a recent-activity timeline.
- **Profile** — minimal screen so the 4th nav tab (`person`) is functional. Not in the original
  mock; added for navigation completeness.

## Interactions

- Bottom-nav tab switching (Home / Rooms / Security / Profile)
- Room card → room detail drill-down (back button, action bar, or `Esc`)
- Quick-control tile toggles (switch + icon + status text)
- Single-select groups: scenes, room filters, warmth, moods, and security mode
  (security mode label updates the armed-status hero)
- Media play / pause
- Thermostat ± stepper on the Home climate hero
- Live status-bar clock

## Design system

- **Type** — Bricolage Grotesque (display), Plus Jakarta Sans (UI), Material Symbols Rounded (icons)
- **Palette** — warm off-white surfaces with a purple (`oklch(0.59 0.16 320)`) accent, defined as
  CSS custom properties in `styles.css`
- **Shape** — soft 20–24px card radii, a 54px device-frame radius

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup for all screens + the shared phone frame |
| `styles.css` | Design tokens + component styles |
| `app.js` | Navigation and interaction layer |

## Running

No build step. Open `index.html` directly, or serve the folder:

```sh
python3 -m http.server 8000   # then visit http://localhost:8000
```

On a phone-width viewport the frame goes full-bleed; on desktop it renders as a centered
device mockup.
