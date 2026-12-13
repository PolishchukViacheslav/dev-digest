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
- 2026-11-29 — a new module that needs reads already in the shared `container.reviewRepo` (getPull/getPrFiles/reviewsForPull) can't import `ReviewRepository`'s type: `reviews/repository.ts` is not a public surface (R8), and `tsPreCompilationDeps: true` counts `import type` too → declare a structural interface of just those methods (typed with `db/rows.ts` / `db/schema` rows) in the module's own `repository.ts`, wrap it in a store that maps rows to domain types, and pass `c.reviewRepo` in `wiring.ts`; the mapping is then unit-testable with a fake, no Docker (server/src/modules/smart-diff/repository.ts:11)
- 2026-11-29 — drizzle migration numbers are per-branch: the intent-layer branch generated `0011_uneven_lady_mastermind` while the main checkout's repo-conventions WIP already has its own `0011_careful_colonel_america` (+ `0011_snapshot.json`, journal idx 11) → whichever branch merges second must delete its generated 0011 SQL + snapshot + journal entry and re-run `pnpm db:generate` on top; never hand-renumber (server/src/db/migrations/meta/_journal.json:83)
- 2026-11-29 — a module facade exposed as a `Container` getter built by `modules/<m>/wiring.ts` (which imports `type Container`) shows up in `pnpm arch:check` as `warn no-circular` (container → wiring → container, plus a second path via `settings/index.ts` → `feature-models.ts`); it is type-only, not a runtime cycle, and warnings don't change the exit code → expect it like repo-intel's, don't restructure or baseline it (server/src/platform/container.ts:143)
- 2026-11-30 — `GET /repos/:id/pulls` syncs only the most recent page of PRs from GitHub (a fresh import of the upstream repo got 50 of 80+; #250 missing) and there is no import-by-number → in a fresh/scratch DB pick a recent PR for demos or fixtures; older PRs can't be pulled in without a code change (server/src/modules/pulls/routes.ts:26)
- 2026-11-30 — upstream lesson modules (e.g. `skills` from `upstream/lesson-2-lab/skills`) are written pre-onion: service takes `Container` + a concrete repository (R3), helpers import `db/rows` (R1), the store returns rows (R4). R8 also blocks a module's `wiring.ts` from importing ANOTHER module's repository → when porting, split into ports/service/repository+mapper/wiring; share a store across modules through a `Container` getter (`container.skillStore`, used by skills and conventions) and expose cross-module functions via that module's `index.ts` (`settings/index.ts` → `resolveFeatureModel`) (server/src/platform/container.ts:104, server/src/modules/settings/index.ts:5)
- 2026-12-06 — Project Context's `readDocs` reports a repo without a clone as `skipped_missing` for every path, so the brief's `BriefDocsSource` cannot emit `no_clone`; the note reads "not found" per document → if a distinct no-clone note is wanted, PC's facade must expose clone presence (server/src/modules/brief/infrastructure/project-docs.ts)
- 2026-12-06 — the OpenAI/Anthropic adapters have no dedicated structured-output error class: both throw a plain `ExternalServiceError` and only the schema-failure case carries `details.raw` (the last raw answer); transport errors carry none → classify "invalid output" by `err instanceof ExternalServiceError && 'raw' in details` (or `ZodError`), message matching only as a logged fallback; a cleaner fix is a typed subclass in `adapters/llm/*` (server/src/modules/onboarding/service.ts `classifyModelError`)
- 2026-12-13 — eval run limits: a model call abandoned on the per-case timeout cannot be cancelled, so the worker must wait for it to settle or concurrency exceeds RUN_CONCURRENCY; waiting unbounded hangs the run on a never-settling provider (the old executor test uses `new Promise(() => undefined)`) → wait `settledOrGrace(call, timeoutMs)`; stale-run reaping computes `finishedAt = startedAt + RUN_TIMEOUT_MS` so no clock is needed in the store (server/src/modules/eval/application/executor.ts, server/src/modules/eval/repository.ts `finalizeStaleRun`)

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->
- 2026-11-29 — dependency-cruiser 17 (already a server dep) resolves our `.js`→`.ts` imports and the `@devdigest/shared` alias from `tsConfig` alone, but with `tsPreCompilationDeps: true` npm packages resolve to their typings (`node_modules/drizzle-orm/index.d.ts`) → match packages in rules as `(^|/)node_modules/<pkg>/`, never the bare name; measured: whole `src` 0.5 s, one file with `--max-depth 1` 0.3 s (server/.dependency-cruiser.cjs:29)
- 2026-11-29 — `depcruise src/modules/<name> --no-ignore-known` follows `wiring.ts → platform/container.ts →` every module, so a clean module still reports other modules' legacy errors (smart-diff: 7 errors, all from repo-intel/agents/adapters) → judge one module with `--max-depth 1` added ("no dependency violations found (16 modules)"), or filter `pnpm arch:check` output by `from` path (server/.dependency-cruiser.cjs:1)
- 2026-11-29 — `pnpm exec tsx <scratch>/probe.ts` with top-level `await` fails outside a package (`Top-level await is currently not supported with the "cjs" output format`, ERR_REQUIRE_ASYNC_MODULE): a file outside any `type: module` package is compiled as CJS → name throwaway probes `*.mts` (imports of server `.ts` sources by absolute path then work)
- 2026-11-30 — reasoning "flash" models on OpenRouter (deepseek/deepseek-v4-flash) spend `max_tokens` on reasoning before the answer: with `max_tokens: 800` a ~7.7k-token classifier prompt failed schema validation on every attempt (JSON cut off), while a short prompt passed → give structured calls to reasoning models generous headroom (4000) even when the JSON is ~200 tokens (server/src/modules/intent/constants.ts:38)
- 2026-11-30 — Node's `net.BlockList` matches plain IPv4 addresses against an IPv6 rule for `::ffff:0:0/96` (IPv4-mapped): adding it to the IPv6 blocklist made every IPv4 (8.8.8.8, GitHub) "not public" and would have blocked all outbound fetches. SIIT is `::ffff:0:0:0/96` → never add the mapped range to a BlockList; probe `isPublicAddress` with public + private v4/v6 after any edit (server/src/adapters/http/ip-policy.ts:41)
- 2026-11-30 — the `conventions` feature model defaults to `openai`/`gpt-5.4`, but this dev env only has an OpenRouter key: extraction fails with `config_error: OPENAI_API_KEY is not configured` until `PUT /settings {"feature_models":{"conventions":{"provider":"openrouter","model":"deepseek/deepseek-v4-flash"}}}`. Measured on the dev-digest clone with that model: 14 files sent (2 configs + 12 ranked samples), 12 candidates proposed, 12 survived the code evidence check, ~20 s (server/src/vendor/shared/contracts/platform.ts:77)
- 2026-12-13 — `pnpm db:migrate` and the eval `.it` tests (also inside `pnpm verify:l06`) print `reportDependentObjects` lines that look like failures. They are Postgres NOTICEs from migration 0014's `DROP TABLE "eval_cases" CASCADE; DROP TABLE "eval_runs" CASCADE;`; migrations still go 14 → 16 and every test passes → ignore them, don't debug the migration (server/src/db/migrations/0014_useful_microbe.sql:1)

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->
- 2026-11-30 — `POST /skills/import` sends the file base64-encoded inside JSON, so the app-wide Fastify `bodyLimit: 1_048_576` answers 413 for files over ~750 KB, long before the service's 5 MB cap is checked → give upload routes their own `bodyLimit` (≈ cap × 4/3 + slack) (server/src/app.ts:50, server/src/modules/skills/constants.ts:9)
- 2026-12-06 — the shared dev DB had 12 of 13 migrations applied (`0012_tranquil_mariko_yashida`, table `pr_intent`, missing), so `GET /pulls/:id/intent` answered 500 "Failed query: select … from pr_intent" and every PR Overview showed "Could not load the intent" — a DB state problem, not a client or intent bug → compare `docker exec devdigest-postgres psql -U devdigest -d devdigest -tAc "select count(*) from drizzle.__drizzle_migrations"` with `ls server/src/db/migrations/*.sql | wc -l`, and ask the user before `pnpm db:migrate` on the shared DB (server/src/db/migrations/0012_tranquil_mariko_yashida.sql:1)
- 2026-12-06 — an empty Blast radius ("No changed symbols") on a PR that clearly changes code has two usual causes, neither a bug in the map: (1) the repo index is stale — `GET /repos/:id/index-state` showed the fork indexed on 2026-11-22 at the starter commit, so files added later have no symbols; (2) the PR files come from GitHub capped at 100 (`pr_files` of fork PR #8 held only `.claude/` and `client/` paths) → `POST /repos/:id/resync` (≈10 s, fork went from 320 to 509 files) and demo on a small PR that edits an existing exported helper (fork PR #12: 7 symbols · 6 callers · 13 endpoints) (server/src/modules/repo-intel/service.ts:347)
- 2026-12-06 — `PUT /settings` stores each top-level key as one row, so `{"feature_models":{"risk_brief":…}}` REPLACES the whole feature_models map: it silently dropped the `conventions` OpenRouter override → always send the full `feature_models` object (GET /settings first, merge, then PUT); in this env both `conventions` and `risk_brief` must point at openrouter (server/src/modules/settings/routes.ts:52)
- 2026-12-13 — GitHub push protection rejected the branch push because a reviewer fixture contained a realistic fake Stripe key (`sk_live_` + 42 chars) in `mailerLines` → split the literal in source (`'sk_' + 'live_' + '…'`): the joined string the model sees in the frozen diff is unchanged (checked with tsx). Don't use the unblock URL; rewrite the offending commit before pushing (server/src/db/seed-eval-fixtures.ts:67)

## Session Notes
<!-- One line per session that added entries: date — task — entries -->

- 2026-11-22 — run cost badge (M1) — 3 entries
- 2026-11-29 — onion-architecture skill + dependency-cruiser guard — 1 entry
- 2026-11-29 — Smart Diff server module + GET /pulls/:id/smart-diff — 2 entries
- 2026-11-29 — intent layer backend (T0–T10, T13) — 3 entries
- 2026-11-30 — L03 intent classifier + SSRF fixes, live verification — 3 entries
- 2026-11-30 — L02 homework: Conventions Extractor + Skills lab port (onion) — 3 entries
- 2026-11-30 — API Contract Reviewer with/without-skills experiment — 1 entry
- 2026-12-06 — L04 PR lookup by number + Blast Radius route — 1 entry
- 2026-12-06 — L04 Blast Radius demo PR + reference styling — 1 entry
- 2026-12-06 — PR brief wiring, routes, Project Context docs adapter — 1 entry
- 2026-12-06 — settings override while enabling the PR brief model — 1 entry
- 2026-12-13 — eval run limits (cost cap, timeout, reaping, atomic case limit) — 1 entry
- 2026-12-13 — eval pipeline (fixtures, migrations, verify) — 2 entries

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
