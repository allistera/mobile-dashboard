# Complete outstanding dashboard quality tasks

## Objective

Implement every remaining quality task identified after the YAML-first review:
UI rollback, YAML schema validation, browser tests, inert-control cleanup, and
the intentional HLS build policy.

## Trace Scope

- One coherent task or task block: close the six follow-up items from the
  post-implementation status review.
- Not mixed with: unrelated feature work or automatic credential rotation in
  an external BrowserAct account.

## Workflow Recipe

- Primary pattern: fan-out-and-synthesize.
- Supporting patterns: TDD and adversarial integration review.
- Routing confidence: 0.9.
- Routing reason: UI reliability, YAML validation, and browser-test/build
  policy have disjoint primary files and verification commands.
- Budget: one parallel wave and three central integration/repair iterations.
- Stop conditions: all agent results accepted, unit/browser/check/build gates
  pass, strict harness closure passes, commit and push succeed.
- Recipe changes: none.

## Continuation Justification

- Required only when this trace is intentionally continued on a later day.

## Constraints

- User instructions: use subagents to implement every outstanding issue in
  parallel; repository instructions also require lint, tests, commit, and push.
- Protected tests: existing 68 unit/store tests plus each new red-first test.
- Scope boundaries: do not commit credentials; BrowserAct token rotation
  requires the user's external account authority.

## Loop

### Orient

- Confirmed `main` was clean and synchronized before dispatch.
- Loaded the canonical YAML-first architecture decision and rebuilt the local
  code graph.

### Inspect

- Confirmed the remaining surfaces: silent optimistic failure in room and
  automation views, inert controls, unused profile presence YAML, missing YAML
  schema enforcement, no browser suite, and a known lazy HLS size warning.

### Decide

- Dispatch one agent per independent seam with non-overlapping edit scopes.
- Preserve YAML as the runtime policy boundary, keep production interfaces
  small, and test observable behavior through those interfaces.

### Act

- Added a versioned optimistic-command runner and applied rollback/error
  behavior to every room-detail mutation and automation toggle.
- Wired Security History to Events, removed redundant/inert View all and Scenes
  affordances, and removed unused profile presence YAML.
- Added centralized build-time validation for all Home Assistant YAML imports,
  with 11 invariant tests and filename/path errors.
- Added three real Chromium smoke scenarios and an intentional 520 kB threshold
  for the lazy, non-precached HLS chunk.
- Added unit and Chromium browser gates to the existing GitHub Actions workflow.

### Verify

- Unit integration: 9 files and 83 tests passed.
- Browser agent: 3/3 Playwright scenarios passed in Chromium. Central rerun was
  blocked only because sandbox approval for localhost hit the environment usage
  cap; production changes after the agent run were unrelated.
- `vp check` passed for 107 formatted files and 53 lint/type-checked files.
- `vp build` passed without the previous HLS warning.

## Subagents

| Stage     | Subtask                                | Evidence Returned                          | Accepted By Orchestrator                                  |
| --------- | -------------------------------------- | ------------------------------------------ | --------------------------------------------------------- |
| Implement | UI command reliability and affordances | 7 red-first tests; 86 source tests green   | Accepted                                                  |
| Implement | YAML schema validation and cleanup     | 11 validator tests; full tests/build green | Accepted with stricter prefix integration repair          |
| Implement | Browser tests and build policy         | 3/3 Chromium scenarios green               | Accepted with central localhost-rerun limitation recorded |

## Memory Updates

- Semantic notes changed:
  `.claude/notes/decisions/quality/dashboard-quality-gates.md`.
- Indexes changed: code graph rebuilt before dispatch and after integration.
- Durable decisions promoted: versioned optimistic rollback, build-time YAML
  validation, and unit/browser/build gates as the quality interface.

## Residual Risk

- BrowserAct token rotation is external to this repository. The token is
  ignored and absent from Git history; the user must rotate it in BrowserAct.

## Subagent Results

- `ui-command-reliability-and-affordances`: DONE; evidence `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/ui-command-reliability-and-affordances-result.md`; accepted by root; Implemented versioned optimistic rollback and removed or wired inert affordances; 7 red-first tests became green
- `yaml-schema-validation`: DONE; evidence `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/yaml-schema-validation-result.md`; accepted by root; Added build-time YAML invariant validation, removed unused presence config, updated docs, and resolved lazy HLS warning policy
- `browser-tests-and-build-policy`: DONE_WITH_CONCERNS; evidence `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/browser-tests-and-build-policy-result.md`; accepted by root; Added Playwright Chromium smoke coverage for navigation, HA connection lifecycle, failed-command rollback, and affordances
