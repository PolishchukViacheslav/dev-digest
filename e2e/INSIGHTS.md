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

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->
- 2026-12-27 — `./scripts/e2e.sh` only warns when `agent-browser` is not on PATH, boots the whole stack, then every flow fails with `spawn agent-browser ENOENT` (0/7); and with a real `GITHUB_TOKEN` in `server/.env` the seeded repository's sync calls GitHub and flows time out → `npm i -g agent-browser` (or prepend a local `node_modules/.bin` to PATH) and run `GITHUB_TOKEN= ./scripts/e2e.sh` (dotenv does not override a variable that is already set) (scripts/e2e.sh:51)

## Session Notes
<!-- One line per session that added entries: date — task — entries -->
- 2026-12-27 — e2e runs for the Agent Performance branch — 1 entry

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
