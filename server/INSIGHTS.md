# Insights — server

Append-only knowledge from past sessions, written by the `engineering-insights` skill. Read before working here.
Entry: `- YYYY-MM-DD — <finding> → <what to do> (path/to/file.ts:LINE)`
Humans prune monthly: drop stale entries, promote repeated ones into CLAUDE.md Gotchas.

## What Works
<!-- Approaches and solutions proven to work in this module -->

## What Doesn't Work
<!-- Dead ends and antipatterns: what was tried, why it failed, what to do instead (highest value) -->

## Codebase Patterns
<!-- Non-obvious conventions, hidden dependencies between files, architecture decisions and their reason -->

- 2026-11-22 — seed demo `agent_runs` sit inside the `if (!pr)` block, so DBs seeded before this change never get them; only a fresh seed shows runs → add demo rows via a one-off script, do NOT `docker compose down -v` to re-seed (server/src/db/seed.ts:99)
- 2026-11-22 — reviewer-core returns `costUsd = null` if ANY chunk lacks a price (no partial sums) → treat null as "unknown" (shows "—"), never coerce to 0 or sum around it (reviewer-core/src/review/run.ts:184)
- 2026-11-22 — `agent_runs.cost_usd` existed in `0000_init`, was dropped in `0009_complex_runaways` and re-added as `0010`; do not assume historic columns still exist → check the latest migration/schema before reading a column (server/src/db/migrations/0009_complex_runaways.sql:1)
- 2026-11-29 — a new module that needs reads already in the shared `container.reviewRepo` (getPull/getPrFiles/reviewsForPull) can't import `ReviewRepository`'s type: `reviews/repository.ts` is not a public surface (R8), and `tsPreCompilationDeps: true` counts `import type` too → declare a structural interface of just those methods (typed with `db/rows.ts` / `db/schema` rows) in the module's own `repository.ts`, wrap it in a store that maps rows to domain types, and pass `c.reviewRepo` in `wiring.ts`; the mapping is then unit-testable with a fake, no Docker (server/src/modules/smart-diff/repository.ts:11)

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->
- 2026-11-29 — dependency-cruiser 17 (already a server dep) resolves our `.js`→`.ts` imports and the `@devdigest/shared` alias from `tsConfig` alone, but with `tsPreCompilationDeps: true` npm packages resolve to their typings (`node_modules/drizzle-orm/index.d.ts`) → match packages in rules as `(^|/)node_modules/<pkg>/`, never the bare name; measured: whole `src` 0.5 s, one file with `--max-depth 1` 0.3 s (server/.dependency-cruiser.cjs:29)
- 2026-11-29 — `depcruise src/modules/<name> --no-ignore-known` follows `wiring.ts → platform/container.ts →` every module, so a clean module still reports other modules' legacy errors (smart-diff: 7 errors, all from repo-intel/agents/adapters) → judge one module with `--max-depth 1` added ("no dependency violations found (16 modules)"), or filter `pnpm arch:check` output by `from` path (server/.dependency-cruiser.cjs:1)

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->

## Session Notes
<!-- One line per session that added entries: date — task — entries -->

- 2026-11-22 — run cost badge (M1) — 3 entries
- 2026-11-29 — onion-architecture skill + dependency-cruiser guard — 1 entry
- 2026-11-29 — Smart Diff server module + GET /pulls/:id/smart-diff — 2 entries

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
