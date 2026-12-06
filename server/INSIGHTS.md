# Insights — server

Append-only knowledge from past sessions, written by the `engineering-insights` skill. Read before working here.
Entry: `- YYYY-MM-DD — <finding> → <what to do> (path/to/file.ts:LINE)`
Humans prune monthly: drop stale entries, promote repeated ones into CLAUDE.md Gotchas.

## What Works
<!-- Approaches and solutions proven to work in this module -->

## What Doesn't Work
<!-- Dead ends and antipatterns: what was tried, why it failed, what to do instead (highest value) -->
- 2026-11-30 — triggering `POST /pulls/:id/review` for a PR whose detail page was never opened: the clone lacks the PR head sha, the `pr_files` fallback is empty (files are synced by `GET /pulls/:id`), so the model gets an EMPTY diff and the run reports `approve`, 0 findings, ~1 s — looks like a clean pass → call `GET /pulls/:id` first (what the UI does) and treat "0 changed file(s)" in the run log as a failed run, not a result (server/src/modules/reviews/diff-loader.ts:19)

## Codebase Patterns
<!-- Non-obvious conventions, hidden dependencies between files, architecture decisions and their reason -->

- 2026-11-22 — seed demo `agent_runs` sit inside the `if (!pr)` block, so DBs seeded before this change never get them; only a fresh seed shows runs → add demo rows via a one-off script, do NOT `docker compose down -v` to re-seed (server/src/db/seed.ts:99)
- 2026-11-22 — reviewer-core returns `costUsd = null` if ANY chunk lacks a price (no partial sums) → treat null as "unknown" (shows "—"), never coerce to 0 or sum around it (reviewer-core/src/review/run.ts:184)
- 2026-11-22 — `agent_runs.cost_usd` existed in `0000_init`, was dropped in `0009_complex_runaways` and re-added as `0010`; do not assume historic columns still exist → check the latest migration/schema before reading a column (server/src/db/migrations/0009_complex_runaways.sql:1)
- 2026-11-30 — upstream lesson modules (e.g. `skills` from `upstream/lesson-2-lab/skills`) are written pre-onion: service takes `Container` + a concrete repository (R3), helpers import `db/rows` (R1), the store returns rows (R4). R8 also blocks a module's `wiring.ts` from importing ANOTHER module's repository → when porting, split into ports/service/repository+mapper/wiring; share a store across modules through a `Container` getter (`container.skillStore`, used by skills and conventions) and expose cross-module functions via that module's `index.ts` (`settings/index.ts` → `resolveFeatureModel`) (server/src/platform/container.ts:104, server/src/modules/settings/index.ts:5)

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->
- 2026-11-29 — dependency-cruiser 17 (already a server dep) resolves our `.js`→`.ts` imports and the `@devdigest/shared` alias from `tsConfig` alone, but with `tsPreCompilationDeps: true` npm packages resolve to their typings (`node_modules/drizzle-orm/index.d.ts`) → match packages in rules as `(^|/)node_modules/<pkg>/`, never the bare name; measured: whole `src` 0.5 s, one file with `--max-depth 1` 0.3 s (server/.dependency-cruiser.cjs:29)
- 2026-11-30 — the `conventions` feature model defaults to `openai`/`gpt-5.4`, but this dev env only has an OpenRouter key: extraction fails with `config_error: OPENAI_API_KEY is not configured` until `PUT /settings {"feature_models":{"conventions":{"provider":"openrouter","model":"deepseek/deepseek-v4-flash"}}}`. Measured on the dev-digest clone with that model: 14 files sent (2 configs + 12 ranked samples), 12 candidates proposed, 12 survived the code evidence check, ~20 s (server/src/vendor/shared/contracts/platform.ts:77)

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->
- 2026-11-30 — `POST /skills/import` sends the file base64-encoded inside JSON, so the app-wide Fastify `bodyLimit: 1_048_576` answers 413 for files over ~750 KB, long before the service's 5 MB cap is checked → give upload routes their own `bodyLimit` (≈ cap × 4/3 + slack) (server/src/app.ts:50, server/src/modules/skills/constants.ts:9)

## Session Notes
<!-- One line per session that added entries: date — task — entries -->

- 2026-11-22 — run cost badge (M1) — 3 entries
- 2026-11-29 — onion-architecture skill + dependency-cruiser guard — 1 entry
- 2026-11-30 — L02 homework: Conventions Extractor + Skills lab port (onion) — 3 entries
- 2026-11-30 — API Contract Reviewer with/without-skills experiment — 1 entry

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
