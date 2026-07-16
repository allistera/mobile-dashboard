# Implement YAML-driven dashboard runtime and security

## Objective

Implement every identified correctness, security, maintainability, and feature
gap, prioritizing YAML as the dashboard runtime source of truth.

## Trace Scope

- One coherent task or task block: YAML runtime schemas, Home Assistant command
  safety, automation validation, background notifications, tests, and docs.
- Not mixed with: unrelated user changes in `AGENTS.md` or `.codex/`.

## Workflow Recipe

- Primary pattern: adversarial-verification
- Supporting patterns: TDD and independent YAML/security review
- Routing confidence: 0.9
- Routing reason: implementation spans data, security, and UI domains that can
  be reviewed independently before final integration.
- Budget: three repair iterations and one subagent wave.
- Stop conditions: independent findings addressed, `vp check`, `vp test`, and
  `vp build` pass, strict harness closure passes, commit and push succeed.
- Recipe changes: none.

## Continuation Justification

- Required only when this trace is intentionally continued on a later day.

## Constraints

- User instructions: implement all prior findings/features; prioritize YAML;
  lint, test, commit, and push straight to `main`.
- Protected tests: new runtime, Home Assistant, automation, notification, and
  dashboard behavior tests written before implementation.
- Scope boundaries: preserve pre-existing `AGENTS.md` and `.codex/` changes.

## Loop

### Orient

- Reviewed project instructions, existing YAML loaders, services, store, views,
  and tests. Confirmed `.codegraph/` is absent; used the Fable code graph script.
- Searched project-local memory; no prior decision covered this feature set.

### Inspect

- Read the YAML loaders, Home Assistant API service, store mutation paths,
  automation generator/renderer, notification preferences, and affected views.
- Independent YAML/runtime review found five correctness gaps; security reviewer
  did not return source evidence before its run was stopped.

### Decide

- Make connection policy, fallback values, security modes/actions, command
  confirmations, notification sync, and automation allowlists YAML-defined.
- Use session-only credentials by default, audited commands with rollback, and
  local validation as the boundary around generated automation JSON.

### Act

- Added failing tests, implemented the YAML schemas/loaders and behavior, and
  updated user-facing and maintainer documentation.
- Repaired all five YAML/runtime review findings: independent element mappings,
  optimistic rollback, stale automation reconciliation, service/target domain
  matching, and shared per-zone active-state semantics.

### Verify

- `vp check` passed with no lint, formatting, or type errors.
- All 68 tests passed after the final live-state reconciliation repair.
- `vp build` passed; the existing HLS chunk-size advisory remains non-fatal.

## Subagents

| Stage  | Subtask                      | Evidence Returned                                    | Accepted By Orchestrator                                              |
| ------ | ---------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------- |
| Review | YAML/runtime source of truth | Five P2 findings; regression tests and fixes applied | Accepted; re-review confirms all resolved                             |
| Review | Security and failure paths   | Reviewer stopped before source inspection            | Not used as evidence; orchestrator review and tests cover the surface |

## Memory Updates

- Semantic notes changed:
  `.claude/notes/decisions/architecture/yaml-runtime-security.md`.
- Indexes changed: generated memory/code graph rebuilt.
- Durable decisions promoted: YAML as the runtime policy boundary, session-only
  credentials by default, audited rollback-capable commands, and local
  validation for generated automation JSON.

## Residual Risk

- Browser storage and Home Assistant CORS remain deployment-dependent; the Hubs
  screen reports connection failures and avoids storing unverified credentials.
- Background automation ownership is identified by the dedicated “Mobile
  Dashboard ·” alias prefix; users should reserve that prefix for app-managed
  automations.
