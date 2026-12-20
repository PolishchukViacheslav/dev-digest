# Insights — reviewer-core

Append-only knowledge from past sessions, written by the `engineering-insights` skill. Read before working here.
Entry: `- YYYY-MM-DD — <finding> → <what to do> (path/to/file.ts:LINE)`
Humans prune monthly: drop stale entries, promote repeated ones into CLAUDE.md Gotchas.

## What Works
<!-- Approaches and solutions proven to work in this module -->

## What Doesn't Work
<!-- Dead ends and antipatterns: what was tried, why it failed, what to do instead (highest value) -->
- 2026-12-06 — Security Reviewer on `deepseek/deepseek-v4-flash` failed 4 of 5 runs on upstream PR #3 (19-file security fixture) with "OpenRouter structured output failed schema validation for Review" after 90–110 s, while the same agent finishes 3-file PRs in ~8 s. The failed run's trace has empty `raw_output` and 0 tokens (usage is dropped on the throw path), and `completeStructured` sends no `max_tokens`, so the cause stays invisible → for big diffs retry or move the agent to a non-reasoning model; to diagnose, record `finish_reason` and `lastRaw` per attempt before throwing (reviewer-core/src/llm/openrouter.ts:115)
- 2026-12-06 — the trusted PROJECT_CONTEXT_POLICY ("name the attached document by its path") is followed unreliably by `deepseek/deepseek-v4-flash`: on fork PR #9 with one attached doc, run 1 applied the doc's rules in all 3 findings but cited nothing, run 2 cited the path in all 3 (runs 4aec9ed8, 687b7f83) → treat citation as best-effort on cheap models; check it with up to 3 runs or a stronger model, don't conclude the injection failed from one run (reviewer-core/src/prompt.ts:45)

## Codebase Patterns
<!-- Non-obvious conventions, hidden dependencies between files, architecture decisions and their reason -->
- 2026-12-20 — `groundFindings` walked the model's `start_line..end_line` line by line, so `end_line: 9e15` past every hunk hung the server → grounding binary-searches merged hunk ranges (`buildLineRanges`); never iterate over a model-supplied range. `buildLineIndex` (still used by `toReviewPayload`) expands a hunk's declared `newLines` when it has no `newLineNumbers` — bounded by the diff header today, but switch it to ranges if it ever sees untrusted headers (reviewer-core/src/grounding.ts)

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->

## Session Notes
<!-- One line per session that added entries: date — task — entries -->
- 2026-12-06 — L04 devdigest-mcp live review runs — 1 entry
- 2026-12-06 — Project Context citation live check — 1 entry
- 2026-12-20 — grounding range check (model-supplied end_line DoS) — 1 entry

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
