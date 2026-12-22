# Home Dashboard

A **Vue 3** single-page app (JavaScript + JSX) implementing the **Home Dashboard.dc.html**
[Claude Design](https://claude.ai/design/p/06ddae97-4bed-43a0-8dea-93db4d3d6dd3) project —
a smart-home control surface. Built with Vite+, Vue Router, and Pinia.

<p align="center">
  <img src="docs/screenshots/home.png" width="340" alt="Home Dashboard on mobile showing the house temperature, media playback and quick controls for lights and an air purifier">
</p>

## Tech stack

- **[Vue 3](https://vuejs.org/)** — components authored as **JSX** render functions
  (`@vitejs/plugin-vue-jsx`), not single-file components
- **[Vite+](https://viteplus.dev/)** — the unified toolchain (`vp` CLI): dev server, build
  (Vite/Rolldown), linting (Oxlint), formatting (Oxfmt), and Node/npm version management
- **[Vue Router](https://router.vuejs.org/)** — one route per screen, with slide/fade transitions
- **[Pinia](https://pinia.vuejs.org/)** — shared interactive state (`src/stores/dashboard.js`)

## Screens

Each screen is a route mounted into the shared phone frame (`src/App.jsx`):

- **Home** (`/`) — greeting with the outdoor temperature when available, an avatar
  that opens Profile, a red warning under “Welcome home” while the front
  or back door is open, scene chips (Home / Night / Movie / Away), a heating
  climate hero with a working ± stepper, a "Running now" list (media + front-door lock, "See
  all" opens Events), and a
  grid of quick-control tiles with live toggles.
- **Rooms** (`/rooms`) — room count header, filter chips (All / Active / Favorites), and a
  6-room grid. Tapping a room slides to the room detail.
- **Room detail** (`/rooms/:id`) — full-bleed hero photo (name/sub from the selected room),
  ambient brightness dial, warmth control (primary light colour temperature), moods (the
  room's Hue scene select, mapped in `room-detail.yaml`), grouped
  light/climate/media/shade controls, and an "All off / Scenes" action bar. Back button,
  action bar, or `Esc` returns. The Living Room shows temperature in the top dial only
  and groups the TV backlight and front lights under “TV Lighting”.
- **Security** (`/security`) — armed-status hero with an Off / Home / Away / Night selector, a
  4-camera live grid, a zones list, and a recent-activity timeline.
- **Unraid** (`/unraid`) — read-only server overview: status, version and uptime,
  CPU and memory with history graphs, storage, and a media search
  that lists the top five movies and series from the connected Seerr on Enter, each with a
  Request button or its current status. Current SABnzbd downloads, with the overall speed and
  time remaining, are at the bottom.
- **Profile** (`/profile`) — opened from the Home avatar; account header and links to
  Home Assistant hubs, events, automations, notification settings, and integrations.
- **Connected hubs** (`/hubs`) — verifies a Home Assistant URL/token before storing it for the
  session, with opt-in persistent storage and an explicit disconnect action.
- **Seerr** (`/integrations/seerr`) — the same verify-then-save form for a Seerr URL and API key,
  under Integrations in Profile. Seerr sends no CORS headers and rejects
  preflight requests, so the Cloudflare Worker in `cloudflare/seerr-cors.js` adds them on
  `media.allisterantosik.com` for `/api/v1/auth/me*`, `/api/v1/search*` and `/api/v1/request`. Use that https address
  as the URL. The Worker is deployed separately from the app: redeploy it after editing the file,
  and add a route for any new Seerr endpoint the dashboard calls.
- **SABnzbd** (`/integrations/sabnzbd`) — the same form for a SABnzbd URL and API key. SABnzbd
  allows browser calls itself, so it needs no Worker, but an https dashboard needs an https URL:
  `https://sab.allisterantosik.com`, a Cloudflare tunnel hostname that publishes only `/api`.
- **Events and automations** — live Home Assistant operational views, including automation
  detail and YAML-policy-validated AI-assisted creation.
- **Notifications** (`/notifications`) — browser alert preferences and optional Home Assistant
  automation sync for background delivery while the dashboard is closed.

## Interactions

- Bottom-nav tab switching (Home / Rooms / Security / Profile)
- Room card → room detail drill-down (slide transition; back button, action bar, or `Esc`)
- Connected hubs → slide-in subpage (back button or `Esc`)
- Quick-control tile toggles (switch + icon + status text), persisted in the store
- Single-select groups: scenes, room filters, warmth, moods, and security mode
  (security mode label updates the armed-status hero)
- Audited Home Assistant commands with confirmation and rollback/error feedback for YAML-marked
  sensitive security actions
- Media play / pause and a release-to-send colour picker that avoids flooding Home Assistant
- Thermostat ± stepper on the Home climate hero

## YAML runtime configuration

`home-assistant/*.yaml` is the runtime source of truth, not just documentation. The loaders in
`src/data/` normalize it for the views and store:

- `home.yaml` and `rooms.yaml` define entities, display flags, chips, and device lists. A value
  Home Assistant has not reported is shown as unknown.
- `security.yaml` defines alarm modes, camera actions, active states, command confirmations,
  audit limits, and background-notification policy. Background sync removes previously installed
  dashboard automations that no longer correspond to a YAML zone.
- `profile.yaml` defines the local allowlists used to validate generated automation JSON before
  it can be reviewed or saved.
- `hubs.yaml` defines allowed URL protocols, verification timeout/response, and credential
  persistence policy.

See `home-assistant/README.md` for the schemas and runtime mapping.

## Live state

The REST client shares a pending Home Assistant snapshot across views and reuses it for
five seconds after it resolves. The live connection updates that snapshot and expires it
when the connection drops. It asks Home Assistant only for the entities named in the YAML
(`src/data/liveEntities.js`), not for every change in the house. The dashboard store handles
shared controls. Room views use
`useRoomStates` to subscribe to their own entities and refresh on reconnect. They poll
every 30 seconds while visible, slowing to five minutes while live updates are connected.

## Design system

- **Type** — Bricolage Grotesque (display), Plus Jakarta Sans (UI), Material Symbols Rounded (icons;
  only those in use ship, so run `npm run icons` after using a new one)
- **Palette** — warm off-white surfaces with a purple (`oklch(0.59 0.16 320)`) accent, defined as
  CSS custom properties in `src/assets/styles.css`
- **Shape** — soft 20–24px card radii, a 54px device-frame radius

## Project structure

```
index.html              Vite entry (mounts #app, loads fonts)
vite.config.js          Vite+ config: plugins + lint/fmt rules + staged hooks
src/
  main.js               createApp → pinia → router → mount, service-worker registration
  App.jsx               phone frame, <RouterView> with transitions, bottom nav,
                        command-error and "new version available" banners
  router/index.js       routes + reactive transition-name logic
  stores/dashboard.js   Pinia store (live state, optimistic commands, rollback)
  data/                 YAML-driven runtime specs (home, rooms, hubs, security, profile)
                        built from home-assistant/*.yaml — the source of truth
  components/           shared UI (Icon, BottomNav, ThermostatDial, RoomLightsGroup, ...)
  composables/          usePollWhileVisible, usePointerDrag, useRoomLights, useEscape, ...
  services/             HA REST/live APIs, audited commands, automation validation
  views/                Dashboard routes and Home Assistant operational subpages
  assets/styles.css     design tokens + component styles
```

## Running

Everything runs through the [Vite+](https://viteplus.dev/) `vp` CLI
(install it once with `curl -fsSL https://vite.plus | bash`); it manages the
Node.js/npm versions for the project automatically. The npm scripts still
work — they call `vp` under the hood.

```sh
vp install    # dependencies
vp dev        # dev server → http://localhost:5173
vp build      # production build → dist/
vp preview    # serve the production build → http://localhost:4173
vp test       # unit and store tests
vp run test:e2e # Playwright browser smoke tests
```

Install the Chromium test browser once on a clean machine with
`npx playwright install chromium` before running the browser suite.

### Lint & format

```sh
vp check        # format check + lint + type-check (what CI runs)
vp check --fix  # apply formatting/lint fixes
vp lint         # lint only
vp fmt          # format in place
```

A pre-commit hook (`.vite-hooks/`, configured by the `staged:` block in
`vite.config.js`) runs `vp check --fix` on staged files automatically.

On a phone-width viewport the frame goes full-bleed; on desktop it renders as a centered
device mockup. Deployed as a Vite SPA on Vercel (see `vercel.json`).
