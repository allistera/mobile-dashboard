# mobile-dashboard

A smart‑home **Home Dashboard** mobile web app, implemented from the
[Claude Design](https://claude.ai/design) project *“Home automation dashboard designs”*
(`Home Dashboard.dc.html`).

It’s a static, dependency‑free single‑page app — open `index.html` in any browser.

## Screens

| Tab | Screen | Highlights |
|-----|--------|-----------|
| 🏠 Home | Dashboard | Greeting, scene chips, heating hero, “Running now”, quick‑control tiles |
| ▦ Rooms | Room grid | 6 rooms with status; tap a room to open its detail |
| ◐ Room detail | Living Room | Brightness dial, warmth, moods, light group, climate, media, shades |
| 📹 Security | Cameras | Armed status, 4 live camera tiles, zone sensors, activity timeline |
| 👤 Profile | Settings | Account + settings list *(added so the 4th nav tab is functional — not in the original mock)* |

## Interactions

- Bottom‑nav tab switching
- Room card → room detail, with a working back button
- Toggle switches, single‑select chips / segmented controls / moods
- Media play ⇄ pause
- Live status‑bar clock

## Design language

- **Type:** Bricolage Grotesque (display) + Plus Jakarta Sans (body)
- **Icons:** Material Symbols Rounded
- **Palette:** warm cream surfaces, a purple accent, `oklch()` throughout — see the tokens in `:root` of `styles.css`

## Files

```
index.html   markup for all five screens + shared status bar / nav
styles.css   design tokens and component classes
app.js       navigation and UI interactions
```

The camera/room “photos” are gradient placeholders, matching the source mock
(which used placeholders rather than real imagery).

## Run

```bash
open index.html          # macOS
# or serve it
python3 -m http.server   # then visit http://localhost:8000
```
