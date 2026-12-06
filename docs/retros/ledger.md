# Workflow retro ledger

One row per `/workflow-retro` run, appended by the skill (`.claude/skills/workflow-retro/`), so multi-agent runs
can be compared over time. Append only: never edit or reorder rows. Findings here are not rules; a person
decides whether one moves into an `INSIGHTS.md`, an agent or a skill.

| Column | Content |
|---|---|
| date | Day of the retro, YYYY-MM-DD |
| workflow | Run under review: `/run-plan <slug>`, a spec or plan step, or another batch of agents |
| source | `deep` (session journals, exact) or `in-context` (what the main session saw; undercounts) |
| agents | Total agents incl. main; nested subagents in brackets |
| tokens in / out / cache read / cache write | Summed over all agents; `n/a` for the split in in-context rows |
| tool calls | All agents |
| wall | First to last record of the run |
| est. cost | From a price table, or Claude Code's cost-state snapshot with its time; `n/a` otherwise |
| top actions | 1–3 proposals, `;`-separated |
| module insights | `<module>: <finding>` pairs about the code, or `none` |

| date | workflow | source | agents | tokens in / out / cache read / cache write | tool calls | wall | est. cost | top actions | module insights |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-06 | `/run-plan` project-context + pr-brief (spec → plan → cross-model → implement → review → verify) | deep | 38 (5 nested) | 1.7k / 1.15M / 131.4M / 4.87M | 1018 | 1h16m | ≈ $61 (price table, claude-api skill 2026-11-03) + OpenRouter $0.25 | cap spec ACs in spec-creator; pass spec research to the planner; brief implementers with task block + relevant insights only | reviewer-core: a `specs` shape change broke server tests that only the per-wave suite caught; project-context: list endpoint kept file text in memory (fixed) |
| 2026-12-06 | `/run-plan` onboarding-tour (spec with an AC budget → plan → cross-model → 3 waves → review → verify) | deep | 11 subagents (spec-creator, planner, 7 implementers, reviewer, verifier) | n/a / 0.30M / 24.6M / n/a | 320 | 52m (21:54–22:46) | ≈ $14.8 subagents (price table, claude-api skill 2026-11-03) + OpenRouter $0.13 review + $0.0004 tour | AC budget in the spec brief removed the second spec round (1 round, 20 ACs vs 2 rounds, 52–58 ACs); implementers stayed ≈ $0.3–1.0 per task; planner still the biggest single cost ($4.6) | client: a run step shown without its folder while Copy added `cd <dir> &&` (fixed b705f51); server: adapters have no typed structured-output error, classify by `details.raw` |
