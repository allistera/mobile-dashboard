# Install Fable Harness

## Objective

Install the Fable Harness skill (github.com/aao-sh/fable-harness) and set up this workspace with the project-local harness on the Claude surface.

## Trace Scope

- One coherent task or task block: install and verify the Fable Harness in mobile-dashboard
- Not mixed with: any dashboard feature work

## Workflow Recipe

- Primary pattern: classify-and-act
- Supporting patterns: none
- Routing confidence: high
- Routing reason: single-domain installation task with a scripted installer
- Budget: single loop run
- Stop conditions: installer succeeds, closure check passes, changes committed
- Recipe changes: none

## Continuation Justification

- Required only when this trace is intentionally continued on a later day.

## Constraints

- User instructions: install the skill and run it to set up this workspace
- Protected tests: none (repository has no test framework)
- Scope boundaries: no changes to application source; only `.claude/` and the marked `fable-harness` block in `CLAUDE.md`

## Loop

### Orient

- Request is to install a third-party agent harness; the safe path is inspect-then-install.

### Inspect

- Cloned aao-sh/fable-harness (commit 1fc4eac) to scratchpad and reviewed SKILL.md and src/fable_harness/installer.py (8748 lines).
- Network use is limited to a throttled read-only GitHub release check and an opt-in Superpowers archive download from obra/superpowers; subprocess use is git-only. No credential access or telemetry found.

### Decide

- Install skill files user-level at ~/.claude/skills/fable-harness (keeps the vendored installer out of this repo); run the installer project-locally with `--agent claude --without-superpowers` (Superpowers left out; can be added later with `--with-superpowers`).

### Act

- Ran `python3 ~/.claude/skills/fable-harness/scripts/install_fable_harness.py . --agent claude --without-superpowers`.
- Installer wrote `.claude/{templates,scripts,notes,decision-traces,memory}` and appended the marked `fable-harness` block to `CLAUDE.md`, preserving existing content.

### Verify

- `release-notice.py check` exit 0; `rebuild-memory.py` ran clean; `new-trace.py` created this trace; `check-closure.py` passed.

## Subagents

| Stage | Subtask            | Evidence Returned | Accepted By Orchestrator |
| ----- | ------------------ | ----------------- | ------------------------ |
| none  | single-domain task | n/a               | n/a                      |

## Memory Updates

- Semantic notes changed: decisions/tooling/fable-harness-install.md (created)
- Indexes changed: notes/\_index.md, memory shards via rebuild-memory.py
- Durable decisions promoted: harness surface + Superpowers decision promoted from this trace

## Residual Risk

- Superpowers skill pack not installed; interactive installs will offer it again.
- `.claude/memory/` contains generated retrieval state; rebuild with `rebuild-memory.py` if it drifts after manual note edits.
