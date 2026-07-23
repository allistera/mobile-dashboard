# Home Dashboard

A **Vue 3** single-page app (JavaScript + JSX) implementing the **Home Dashboard.dc.html**
[Claude Design](https://claude.ai/design/p/06ddae97-4bed-43a0-8dea-93db4d3d6dd3) project —
a smart-home control surface. Built with Vite+, Vue Router, and Pinia.

## Tech stack

- **[Vue 3](https://vuejs.org/)** — components authored as **JSX** render functions
  (`@vitejs/plugin-vue-jsx`), not single-file components
- **[Vite+](https://viteplus.dev/)** — the unified toolchain (`vp` CLI): dev server, build
  (Vite/Rolldown), linting (Oxlint), formatting (Oxfmt), and Node/npm version management
- **[Vue Router](https://router.vuejs.org/)** — one route per screen, with slide/fade transitions
- **[Pinia](https://pinia.vuejs.org/)** — shared interactive state (`src/stores/dashboard.js`)
- **[Sentry](https://sentry.io/)** — errors, route performance, Web Vitals, logs, metrics, and
  production session replay

## Screens

Each screen is a route mounted into the shared phone frame (`src/App.jsx`):

- **Home** (`/`) — greeting + avatar, scene chips (Home / Night / Movie / Away), a heating
  climate hero with a working ± stepper, a "Running now" list (media + front-door lock), and a
  grid of quick-control tiles with live toggles.
- **Rooms** (`/rooms`) — room count header, filter chips (All / Active / Favorites), and a
  6-room grid. Tapping a room slides to the room detail.
- **Room detail** (`/rooms/:id`) — full-bleed hero photo (name/sub from the selected room),
  ambient brightness dial, warmth segmented control, mood selector, grouped
  light/climate/media/shade controls, and an "All off / Scenes" action bar. Back button,
  action bar, or `Esc` returns.
- **Security** (`/security`) — armed-status hero with an Off / Home / Away / Night selector, a
  4-camera live grid, a zones list, and a recent-activity timeline.
- **Profile** (`/profile`) — account header and links to Home Assistant hubs, events,
  automations, and notification settings.
- **Connected hubs** (`/hubs`) — verifies a Home Assistant URL/token before storing it for the
  session, with opt-in persistent storage and an explicit disconnect action.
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

- `home.yaml` and `rooms.yaml` define entities, display flags, chips, device lists, and fallback
  values used when Home Assistant is unavailable.
- `security.yaml` defines alarm modes, camera actions, active states, command confirmations,
  audit limits, and background-notification policy. Background sync removes previously installed
  dashboard automations that no longer correspond to a YAML zone.
- `profile.yaml` defines the local allowlists used to validate generated automation JSON before
  it can be reviewed or saved.
- `hubs.yaml` defines allowed URL protocols, verification timeout/response, and credential
  persistence policy.

See `home-assistant/README.md` for the schemas and runtime mapping.

## Design system

- **Type** — Bricolage Grotesque (display), Plus Jakarta Sans (UI), Material Symbols Rounded (icons)
- **Palette** — warm off-white surfaces with a purple (`oklch(0.59 0.16 320)`) accent, defined as
  CSS custom properties in `src/assets/styles.css`
- **Shape** — soft 20–24px card radii, a 54px device-frame radius

## Project structure

```
index.html              Vite entry (mounts #app, loads fonts)
vite.config.js          Vite+ config: plugins + lint/fmt rules + staged hooks
src/
  main.js               createApp → pinia → router → mount
  App.jsx               phone frame, <RouterView> with transitions, bottom nav
  router/index.js       routes + reactive transition-name logic
  stores/dashboard.js   Pinia store (live state, optimistic commands, rollback)
  data/                 YAML-driven runtime specs (home, rooms, hubs, security, profile)
                        built from home-assistant/*.yaml — the source of truth
  components/           Icon, BottomNav
  composables/          useEscape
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

## Sentry

Browser observability starts before Vue mounts. The checked-in public DSN reports to the shared
dashboard project by default; set `VITE_SENTRY_DSN` to target another project. Development events
are labelled `development`; replay and log capture run only in production. Default PII collection
is disabled.

For readable production stack traces, configure these server-side environment variables in
Vercel (never expose them with a `VITE_` prefix):

```text
SENTRY_AUTH_TOKEN=sntrys_...
SENTRY_ORG=your-organization-slug
SENTRY_PROJECT=your-project-slug
```

Configured production builds inject Debug IDs, upload hidden source maps, then delete the maps
from `dist` before deployment. `VERCEL_GIT_COMMIT_SHA` identifies both browser events and the
uploaded release. `VITE_SENTRY_RELEASE` or `SENTRY_RELEASE` can override it outside Vercel. Local
builds skip source-map generation and need no Sentry credentials.

Custom Sentry metrics track Home Assistant REST request and command success rates/latency plus
live WebSocket connection health. Attributes use endpoint templates and command types only; URLs,
entity IDs, labels, credentials, and error messages are never attached.
