---
memory_schema: atomic-v1
type: canonical-decision
status: active
scope: decisions/tooling/fable-harness-install
canonical: true
thesis: Install Fable Harness
atomic: true
tags:
  - category/decisions
  - area/tooling
  - topic/fable-harness-install
properties:
  - category=decisions
  - area/tooling
  - topic=fable-harness-install
  - scope=decisions/tooling/fable-harness-install
moc: ../../_moc/decisions.md
links:
  - ../../_moc/decisions.md
sources:
  - ../../../decision-traces/2026-07-09-105356-install-fable-harness.md
last_verified: 2026-07-09
supersedes:
validation:
  - atomic
  - thesis-title
  - connects
  - unique
  - metadata
---

# Install Fable Harness

## Durable Fact Or Decision

- Install skill files user-level at ~/.claude/skills/fable-harness (keeps the vendored installer out of this repo); run the installer project-locally with `--agent claude --without-superpowers` (Superpowers left out; can be added later with `--with-superpowers`).

## Evidence

- Source trace: `.claude/decision-traces/2026-07-09-105356-install-fable-harness.md`
- Verification: - `release-notice.py check` exit 0; `rebuild-memory.py` ran clean; `new-trace.py` created this trace; `check-closure.py` passed.

## Operational Use

- Load this note before opening the full trace when the task touches `tooling`.

## Revalidation

- Reopen the source trace if this decision becomes contested or stale.
