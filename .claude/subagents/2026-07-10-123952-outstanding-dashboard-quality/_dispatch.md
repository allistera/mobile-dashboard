# Subagent Dispatch

## Task

Implement all remaining mobile-dashboard quality tasks with TDD

## Workflow Role

Pattern: `fan-out-and-synthesize`
Wave purpose: Implement three independent quality domains concurrently

## Invocation

Dispatch using the available subagent tool. In Codex, first verify which subagent spawn tool is exposed, then use it.
The installed Fable Harness instructions are standing project-level user authorization for this automatic dispatch when the independence check passes.
Do not ask the user for another trigger phrase or per-prompt permission before dispatching these briefs.
If no subagent tool is available, or a higher-priority runtime policy blocks dispatch, execute these briefs sequentially and record that as a platform limitation in the active decision trace.
Dispatch mode: `parallel`.

## Briefs

| Domain                                 | Brief                                                                                                         | Status  | Accepted By Orchestrator |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------- | ------------------------ |
| ui-command-reliability-and-affordances | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/ui-command-reliability-and-affordances.md` | DONE    | root                     |
| yaml-schema-validation                 | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/yaml-schema-validation.md`                 | pending |                          |
| browser-tests-and-build-policy         | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/browser-tests-and-build-policy.md`         | pending |                          |

## Parallel Waves

## Wave 1

Dispatch all domains in the same wave simultaneously when a platform subagent tool is available.

| Domain                                 | Brief                                                                                                         | Status  | Accepted By Orchestrator |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------- | ------------------------ |
| ui-command-reliability-and-affordances | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/ui-command-reliability-and-affordances.md` | DONE    | root                     |
| yaml-schema-validation                 | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/yaml-schema-validation.md`                 | pending |                          |
| browser-tests-and-build-policy         | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/browser-tests-and-build-policy.md`         | pending |                          |

## Dispatch Prompts

Use the available subagent spawn tool with this brief as the message (for example, `spawn_agent` when that tool is exposed):
`.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/ui-command-reliability-and-affordances.md`

Use the available subagent spawn tool with this brief as the message (for example, `spawn_agent` when that tool is exposed):
`.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/yaml-schema-validation.md`

Use the available subagent spawn tool with this brief as the message (for example, `spawn_agent` when that tool is exposed):
`.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/browser-tests-and-build-policy.md`

## Orchestrator Duties

- Pass one brief per subagent.
- Keep subagent scopes disjoint when edits are allowed.
- Review returned evidence before accepting it.
- Promote durable facts only through semantic notes after verification.
- Update this dispatch file and the active trace with outcomes.

## Plan Directory

`.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality`

## Result Log

- `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/ui-command-reliability-and-affordances-result.md`: DONE, accepted by root - Implemented versioned optimistic rollback and removed or wired inert affordances; 7 red-first tests became green

| yaml-schema-validation | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/yaml-schema-validation-result.md` | DONE | root |

- `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/yaml-schema-validation-result.md`: DONE, accepted by root - Added build-time YAML invariant validation, removed unused presence config, updated docs, and resolved lazy HLS warning policy

| browser-tests-and-build-policy | `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/browser-tests-and-build-policy-result.md` | DONE_WITH_CONCERNS | root |

- `.claude/subagents/2026-07-10-123952-outstanding-dashboard-quality/results/browser-tests-and-build-policy-result.md`: DONE_WITH_CONCERNS, accepted by root - Added Playwright Chromium smoke coverage for navigation, HA connection lifecycle, failed-command rollback, and affordances

## Session Closure Log

- 2026-07-10T11:53:52.632865+00:00: closed=none; kept-open=none; close-unavailable=none; unchanged=browser-tests-and-build-policy, ui-command-reliability-and-affordances, yaml-schema-validation
