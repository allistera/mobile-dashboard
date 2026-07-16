# Subagent Brief: ui-command-reliability-and-affordances

## Objective

- Help the orchestrator with this task: Implement all remaining mobile-dashboard quality tasks with TDD
- Assigned domain: ui-command-reliability-and-affordances

## Scope

- Read:
  - src/views/RoomDetailView.jsx
  - src/views/AutomationsView.jsx
  - src/views/SecurityView.jsx
  - home-assistant
  - src/data
  - vite.config.js
  - package.json
  - tests
- Edit:
  - Only edit files explicitly assigned later by the orchestrator.
- Do not touch:
  - Protected tests unless the orchestrator explicitly says the test itself is wrong and replaces it with an equally strict test.
  - Semantic notes or memory indexes.

## Active Decisions

- The main orchestrator owns final decisions, memory promotion, and integration.
- This subagent returns evidence and recommendations, not durable memory changes.

## Protected Tests

- src/stores/dashboard.test.js
- src/data/runtimeSpec.test.js

## Current Trace

- .claude/decision-traces/2026-07-10-123937-outstanding-dashboard-quality.md

## Operating Rules

- Stay inside the assigned domain.
- Prefer read/check/report unless the orchestrator explicitly permits edits.
- Do not promote semantic notes or memory directly.
- Return concise evidence for acceptance or rejection.

## Expected Evidence

- Status: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED
- Files read:
- Commands run:
- Findings:
- Risks:
- Suggested memory updates:

## Verification Command

```text
vp check && vp test && vp build
```
