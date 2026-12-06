# specs — cross-package

What we are **building** and why: one spec per feature, with acceptance criteria the plan, the code
and the final verification are traced against.

## Where a spec lives

| Feature touches | Location |
|---|---|
| ≥ 2 packages (`server`, `client`, `reviewer-core`, `mcp-server`, `e2e`) | here, top-level `specs/` |
| one package | `<package>/specs/` (`server/specs/`, `client/specs/`, `reviewer-core/specs/`, `mcp-server/specs/`) |
| `e2e` only | here — `e2e/specs/` holds executable flow JSON, never Markdown |

Top-level `specs/` holds **only** specs that span several packages or modules.

## Conventions

- **Name:** `YYYY-MM-DD-<kebab-slug>.md` (e.g. `2026-12-06-prior-prs-in-blast-radius.md`).
- **Written by** the [`spec-creator`](../.claude/agents/spec-creator.md) agent — run `/spec <request>`.
  Template: [`_template.md`](_template.md). Specs are in English.
- **Content:** WHAT and WHY only — problem, non-goals, flows, input provenance, contract shapes,
  EARS acceptance criteria (`<PREFIX>-ACn`, priority P1/P2/P3, verification), budgets with units,
  edge cases. No HOW: no file-by-file steps, no function names to write.
- **Reviewed by a human.** Status lifecycle:
  `Draft` (open `[NEEDS CLARIFICATION]` markers or not yet approved) → `Approved` (no markers, user
  approved) → `Done` (shipped; traceability table filled from the plan-verifier's matrix).
  An Approved spec changes only through `spec-creator`, which sets it back to `Draft`.
- **The plan** lives in `docs/plans/<slug>.md` (same slug, no date), written by the
  [`implementation-planner`](../.claude/agents/implementation-planner.md) from an Approved spec; its
  tasks reference the spec's AC-IDs.
- When shipped, move lasting "how it works" knowledge into `docs/` (or `<package>/docs/`).

```
spec-creator → specs/…/YYYY-MM-DD-<slug>.md (Approved) → implementation-planner → docs/plans/<slug>.md
  → /run-plan → implementer(s) → architecture-reviewer (fix loop) → plan-verifier (AC → task → test → commit)
```
