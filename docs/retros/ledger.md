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
| 2026-12-21 | two worktrees in parallel: `/run-plan` multi-agent-review (A) ∥ `/run-plan` export-to-ci (B), then audits, fixes, merge A → B, security reviews, live CI check | deep (`analyze_journals.py` on both worktree sessions + the main session) | A 13 · B 19 (1 nested) · main 32 (6 nested) | A 2.0k / 512k / 73.4M / 2.10M · B 7.5k / 537k / 96.0M / 1.86M · main 4.2k / 2.51M / 495.8M / 8.80M | 571 · 1009 · 2217 | fan-out 72 min (61.6 min real overlap); 3h15m from fan-out start to both branches verified | A $31.03 + B $23.72 (Claude Code result JSON, subscription); main n/a; OpenRouter ≈ $0.0094 for 1-vs-3, memory and CI checks; merge: 8 conflicts, all declared shared files, 0 unexpected | gate headless `/run-plan` reports with an independent audit (B claimed 38/38 at 4 done / 17 partial / 17 missing); cap vitest workers and kill orphaned workers after headless sessions; brief implementers with the design inventory | reviews: verdict was not recomputed after suppression; memory/redact: quadratic regexes on diff text; ci: Jenkins bound secrets for fork PRs; stats: raw SQL rejected a Date so the endpoint never answered |
| 2026-12-26 | same run as 2026-12-21: two features in parallel (measured) vs one after the other (estimated from the same journals) | deep (every record of the three sessions labelled A, B, both or shared; active time = gaps ≤ 300 s, unioned per label; literal and refined labelling give the ranges) | A 13 · B 19 · main 33 subagents (to 00:10) | parallel 13.8k / 3.58M / 671.6M / 12.87M (688.1M) · sequential est. 596.9–663.5M (3.31–3.49M out): parallel +4–15 % | 571 · 1009 · 2217 (same run) | parallel 281.7 active min in a 321.6 min window, A and B at the same time 88–133 min · sequential est. 376–446 active min: parallel saved 1.6–2.7 h (25–37 %) | n/a (subscription); Opus wrote 2.31M of 3.58M output tokens | one verifying session per worktree after the fan-out (the main session was one serial stream: 116 active min plus 180 min of its Opus fix agents); declare shared files up front (merge + re-checks: 24.5–91.2M tokens, 8 conflicts, 0 unexpected); rerun this comparison on the next parallel run | none |
