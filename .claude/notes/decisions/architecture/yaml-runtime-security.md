---
memory_schema: atomic-v1
type: canonical-decision
status: active
scope: decisions/architecture/yaml-runtime-security
canonical: true
thesis: Implement YAML-driven dashboard runtime and security
atomic: true
tags:
  - category/decisions
  - area/architecture
  - topic/yaml-runtime-security
properties:
  - category=decisions
  - area=architecture
  - topic=yaml-runtime-security
  - scope=decisions/architecture/yaml-runtime-security
moc: ../../_moc/decisions.md
links:
  - ../../_moc/decisions.md
sources:
  - ../../../decision-traces/2026-07-10-114904-yaml-runtime-security.md
last_verified: 2026-07-10
supersedes:
validation:
  - atomic
  - thesis-title
  - connects
  - unique
  - metadata
---

# Implement YAML-driven dashboard runtime and security

## Durable Fact Or Decision

- Make connection policy, fallback values, security modes/actions, command
  confirmations, notification sync, and automation allowlists YAML-defined.
- Use session-only credentials by default, audited commands with rollback, and
  local validation as the boundary around generated automation JSON.

## Evidence

- Source trace: `.claude/decision-traces/2026-07-10-114904-yaml-runtime-security.md`
- Verification: - `vp check` passed with no lint, formatting, or type errors. - All 68 tests passed after the final live-state reconciliation repair. - `vp build` passed; the existing HLS chunk-size advisory remains non-fatal.

## Operational Use

- Load this note before opening the full trace when the task touches `architecture`.

## Revalidation

- Reopen the source trace if this decision becomes contested or stale.
