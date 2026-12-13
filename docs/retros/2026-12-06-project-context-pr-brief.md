# Workflow retro — Project Context + PR Brief (2026-12-06)

Source: `deep` — `.claude/skills/workflow-retro/scripts/analyze_journals.py` on the session journal and its 37
subagent journals (one run, 20:30–21:47 local). Cost is an estimate from a price table
(Claude Opus 5.5 $4 / $20 per MTok, cache read $0.20, cache write 5 m $5 / 1 h $8; Claude Sonnet 5.5 $2 / $10,
cache read $0.10, cache write 5 m $2.50 / 1 h $4 — list prices from the `claude-api` skill's model table cached
2026-11-03; cache-write rates assume the standard 1.25× / 2× of input). OpenRouter calls are listed separately.

## What ran

spec-creator → (owner answers relayed) → implementation-planner → cross-model plan review → `/run-plan`
procedure (waves of implementers) → architecture-reviewer → fix round → plan-verifier, twice in parallel: Project
Context (PC) and PR Brief (PB). 38 agents in total (main + 37 subagents, 5 of them nested researchers under
spec-creator), max depth 2, max 5 subagents at once, parallelism ×2.06 over a 1 h 09 m window.

## Numbers

| Agent type | n | Turns | Tool calls | Output tok | Cache read | Est. cost |
|---|---|---|---|---|---|---|
| main (orchestration, commits, tracker) | 1 | 178 | 197 | 227 k | 56.2 M | $21.89 |
| implementer (Sonnet) | 22 | ~300 | 307 | ~370 k | ~27 M | $11.72 |
| implementation-planner (Opus) | 2 | 111 | 119 | 174 k | 19.1 M | $10.02 |
| spec-creator (Opus) | 2 | 64 | 84 | 225 k | 7.9 M | $8.38 |
| general-purpose (Opus, agent registry + skills) | 2 | 98 | 123 | 120 k | 12.6 M | $6.67 |
| architecture-reviewer (Sonnet) | 2 | 19 | 104 | 31 k | 1.7 M | $1.13 |
| researcher (Sonnet, nested) | 5 | 52 | 68 | 34 k | 1.3 M | $0.94 |
| plan-verifier (Sonnet) | 2 | — | — | — | — | $0.59 |
| **Total** | **38** | **830** | **1 018** | **1.15 M** | **131.4 M** (hit 96 %) | **≈ $61** |

OpenRouter (product calls made while testing, billed separately): cross-model plan reviews
`openai/gpt-5.6-terra` $0.13 (PC) + $0.12 (PB); three review runs on fork PR #9 ≈ $0.0011; two brief
generations with `deepseek/deepseek-v4-flash` (cost not returned by the route, a few tenths of a cent).

Wall time per step: specs 16–19 min each (two rounds), plans 12–14 min each, implementer tasks 32 s – 4.8 min
(median ≈ 1.5 min), reviews 1.3–2.3 min, verifiers 1.7 min.

## What was hard, what was easy

- **spec-creator** wrote 58 (PC) and 52 (PB) acceptance criteria in the first draft. A second round was needed
  to consolidate them to 30 / 31 and move process items (agent-written spec, cross-model note, PR + video) into
  delivery checks. Its open questions were good: three blocking ones per spec, each with a sensible default, and
  it found real design gaps (doc blocks not labelled by path, `specs_read` without tokens, the model not told to
  cite documents — which later decided PC-AC17).
- **implementation-planner** was the most expensive specialist per run (~$5 each, ~60 Bash calls, ~10 M cache
  read). It re-explored code the spec-creator had already read.
- **implementers** were cheap and fast on Sonnet and stayed in their owned paths; no `git stash`, no scope drift
  across 22 tasks running up to 5 at once in one checkout.
- **Cross-package break slipped past a narrow test run.** T5 changed reviewer-core's `specs` shape and ran only
  reviewer-core tests; two server tests that call reviewer-core broke and were caught only by the per-wave full
  server suite (fixed in bd5d492).
- **The cheap reviewer model ignored the cite rule once.** PC-AC17 passed on the second of three allowed runs.
- **Architecture reviews paid off.** PB: a P1 gap (a manually collapsed diff group stayed closed on a focus jump)
  and a duplicated range cap that could let validation drift from the prompt. PC: the document list kept the text
  of up to 1 000 files in memory (resource exhaustion from repo content).

## Duplicated context

| File | Agents | Reads |
|---|---|---|
| `server/INSIGHTS.md` | 14 | 15 |
| `docs/plans/project-context.md` | 12 | 26 |
| `docs/plans/pr-brief.md` | 11 | 21 |
| `client/INSIGHTS.md` | 10 | 14 |
| `server/src/vendor/shared/contracts/brief.ts` | 10 | 12 |
| `server/src/modules/intent/service.ts` | 8 | 10 |

## Actions

1. **Cap the spec size in spec-creator** (≤ 30 ACs, ≤ 18 P1; process items go to a Delivery checks list) — saves
   one full spec round (~$4 and ~10 min per feature).
2. **Hand the planner the spec-creator's research** (the researcher reports and the files they cited) instead of
   letting it re-explore — the planners were 16 % of the bill.
3. **Brief implementers with the task block and the two or three INSIGHTS entries that apply**, not "read the
   plan and the module INSIGHTS" — the plan files were read 47 times by 23 agents.
4. **For a task that changes reviewer-core or `vendor/shared`, name the consumer tests in the brief** (server
   tests that call `assemblePrompt`), or let `/run-plan` run the consumer package's suite right after that task.
5. Keep architecture-reviewer and plan-verifier on Sonnet ($0.5–0.6 per run each) — both found real issues.
