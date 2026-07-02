# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Toolchain — Vite+ (`vp`)

This project uses [Vite+](https://viteplus.dev/) as its unified toolchain. `vp` lives at
`~/.vite-plus/bin` (export onto PATH in non-interactive shells). The npm scripts wrap `vp`.

- `vp install` — dependencies (manages Node/npm versions itself; plain `npm ci` fails the
  `devEngines` npm-11 pin on older npm)
- `vp dev` / `vp build` / `vp preview`
- `vp check` — format + lint + type-check; exactly what CI runs. `vp check --fix` to apply.
- A pre-commit hook (`.vite-hooks/`, from the `staged:` block in `vite.config.js`) runs
  `vp check --fix` on staged files — commits auto-format.
- All lint/format config lives in `vite.config.js` (no rc files).
  `typescript/no-floating-promises` is deliberately **off**: store fetch/refresh actions are
  fire-and-forget and handle their own errors — do not add `void`/`await` at call sites.

There are no tests (no test framework configured; CI is check + build only).

## Architecture rules

- Vue 3 components are **JSX render functions** (`.jsx`, `defineComponent` + `setup()` returning
  JSX) — never single-file components.
- `home-assistant/*.yaml` (one file per page) is the **single source of truth** for what appears
  on each screen. Prefixed elements are data-driven: `tile_*` (home quick controls), `zones_*`
  (security zones), the `rooms:` list — adding/reordering these is a YAML-only change; the
  loaders in `src/data/` build the arrays the store consumes. Don't hard-code per-element config
  in JS.
- **Before wiring any HA entity into the YAML or store, verify it exists via the Home Assistant
  MCP tools** — spec placeholders are often wrong (wrong domain, wrong value path, entity
  doesn't exist).
- Live-state wiring pattern (see `src/stores/dashboard.js`): a `fetchX()` action per element
  that fails silently when HA is unreachable; views poll on mount + 30s interval; writable
  elements update optimistically, `callService(...)` to HA, and use a ~6s post-edit guard so a
  poll can't revert an in-flight write. Follow this shape for new wired elements.
- HA connection config is read from localStorage key `homeAssistant` (`{ url, token }`, set on
  the Hubs screen); when unset, everything falls back to the hard-coded design placeholder
  values.

## Git etiquette

Commit straight to `main` and push after each change — no branches or PRs. Pushing `main`
deploys via Vercel, so never push a failing `vp build`.
