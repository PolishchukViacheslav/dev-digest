# Insights — reviewer-core

Append-only knowledge from past sessions, written by the `engineering-insights` skill. Read before working here.
Entry: `- YYYY-MM-DD — <finding> → <what to do> (path/to/file.ts:LINE)`
Humans prune monthly: drop stale entries, promote repeated ones into CLAUDE.md Gotchas.

## What Works
<!-- Approaches and solutions proven to work in this module -->

## What Doesn't Work
<!-- Dead ends and antipatterns: what was tried, why it failed, what to do instead (highest value) -->
- 2026-12-06 — Security Reviewer on `deepseek/deepseek-v4-flash` failed 4 of 5 runs on upstream PR #3 (19-file security fixture) with "OpenRouter structured output failed schema validation for Review" after 90–110 s, while the same agent finishes 3-file PRs in ~8 s. The failed run's trace has empty `raw_output` and 0 tokens (usage is dropped on the throw path), and `completeStructured` sends no `max_tokens`, so the cause stays invisible → for big diffs retry or move the agent to a non-reasoning model; to diagnose, record `finish_reason` and `lastRaw` per attempt before throwing (reviewer-core/src/llm/openrouter.ts:115)

## Codebase Patterns
<!-- Non-obvious conventions, hidden dependencies between files, architecture decisions and their reason -->

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->

## Session Notes
<!-- One line per session that added entries: date — task — entries -->
- 2026-12-06 — L04 devdigest-mcp live review runs — 1 entry

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
