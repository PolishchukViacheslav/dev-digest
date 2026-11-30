# Insights — e2e

Append-only knowledge from past sessions, written by the `engineering-insights` skill. Read before working here.
Entry: `- YYYY-MM-DD — <finding> → <what to do> (path/to/file.ts:LINE)`
Humans prune monthly: drop stale entries, promote repeated ones into CLAUDE.md Gotchas.

## What Works
<!-- Approaches and solutions proven to work in this module -->

## What Doesn't Work
<!-- Dead ends and antipatterns: what was tried, why it failed, what to do instead (highest value) -->

## Codebase Patterns
<!-- Non-obvious conventions, hidden dependencies between files, architecture decisions and their reason -->
- 2026-11-30 — the PR routes have `loading.tsx` skeletons, so `wait --url …/pulls` passes while rows are still skeletons and a following `find text "<row>" click` fails → after a `wait --url` to a dynamic route, `wait --text` for the content before clicking it (e2e/specs/04-pr-findings.flow.json:7)

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->

## Session Notes
<!-- One line per session that added entries: date — task — entries -->
- 2026-11-30 — e2e assertions made specific after the client Next.js restructure — 1 entry

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
