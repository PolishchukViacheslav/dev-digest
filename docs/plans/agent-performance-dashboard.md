# Implementation Plan: Agent Performance dashboard

| Field | Value |
|---|---|
| Status | Approved (2026-12-27, by the implementing engineer under the product owner's delegation, relayed by the main session — same delegation as the spec) |
| Spec | `specs/agent-performance-dashboard.md` (Approved 2026-12-27; decisions D1–D9 (D9 added after review), defaults E1–E24; 29 criteria, 18 P1 / 11 P2) |
| Execution mode | multi-agent — chosen by the implementing engineer (relayed by the main session) on 2026-12-27: at most 3 `implementer`s at the same time, all in this one working tree; contracts first, then parallel strands with non-overlapping owned paths |
| Date | 2026-12-27 |

## Overview
The existing `agent-stats` server module and the two existing screens are extended, not replaced (D7). The server
gains one pure window resolver shared by `GET /agent-performance` and `GET /agents/:id/stats` (presets 1/7/30/90 days
or a UTC custom range, equal-length previous span, window echo), one per-agent aggregation used by both the dashboard
row and the Stats tab, and a cost summary that separates provider-billed from estimated cost. The cost source is
recorded at write time: reviewer-core's OpenRouter provider and the server's Anthropic/OpenAI adapters report it per
call, reviewer-core folds it per run, the run executor and the CI ingest store it in the new nullable
`agent_runs.cost_source` column, and the CI runner writes it to an optional artifact field. The client gets a shared
window picker, caption, Sync CI button, accept-rate display ("78% (14/18)" + "small sample") and cost provenance badge,
then the Agent Performance view and the Stats tab are rebuilt on them with URL-held window and sort state, honest
loading/empty/error states and no non-GET request outside Sync CI.

## Feasibility notes & recommendations
- **APD-AC1** is already implemented: `client/src/vendor/ui/nav.ts:44` (GLOBAL entry, Activity icon),
  `client/src/components/app-shell/helpers.ts:40` (active key), `client/src/vendor/ui/shell/NavItem.tsx:23-51`
  (`aria-current`, accent bar, accent icon, weight 600). → Only a test is planned (T5). No WHAT change.
- **APD-AC5** asks for 400 `invalid_window`, but the app-wide handler turns every Zod schema failure into 422
  `validation_error` (`server/src/app.ts:129-136`), and the current route test pins 422
  (`server/test/agent-stats-route.test.ts:27-41`). Rules such as "To ≤ today" also need the clock, which a static
  schema cannot hold. → The route keeps a permissive query schema (three optional strings) and parses the window with
  the pure domain function `parseStatsWindow(query, now)`, which throws `AppError('invalid_window', <rule>, 400,
  { param })` before `getContext` (parse at the edge, R6; routes may import domain, R2 forbids only db/repositories).
  The old 422 test is replaced. HOW only.
- **E13** (hide the accept-rate trend arrow when the previous period is a small sample) needs the previous period's
  decided count, which the `AgentStatsRow` contract in the spec does not carry (only `accept_rate_prev`). → Rec, applied
  by default: add one additive field `decided_prev: int` to `AgentStatsRow` (T1). No AC changes. spec-creator should
  record the field in the spec's Contracts section; if the owner rejects it, the arrow falls back to "hidden when
  `accept_rate_prev` is null or the current row is a small sample".
- **NFR Payload (week series ≤ 53 points)** conflicts at one edge with E4 (UTC Monday weeks): a 366-day window that
  starts on a Sunday touches 54 Monday-aligned weeks (1-day first bucket + 52 full weeks + 2 days). → The plan buckets
  exactly as E4 says and bounds the weekly series at ≤ 54 in tests; spec-creator may amend the NFR to ≤ 54. No AC changes.
- **NFR Requests on the Stats tab page:** the agent editor's left column renders agent cards whose stats line reads
  `GET /agent-performance?days=30` (`client/src/app/agents/[id]/page.tsx:12`, `:106`,
  `client/src/app/agents/_components/AgentCard/AgentCardStats.tsx:12`), kept by DC-6. That GET exists today and is not
  part of the Stats tab content. Sync CI invalidates all stats queries (fresh card figures after new CI runs), so on that
  page it refetches the card line too. → The "1 stats GET" budgets are asserted per screen content (component tests of
  the Stats tab and the dashboard); the page-level extra GET is accepted. Rec: accept.
- **APD-AC20 "retries included":** transport retries inside the OpenAI SDK (`maxRetries`,
  `reviewer-core/src/llm/openrouter.ts:55`) and the server adapters' `withRetry` (`server/src/adapters/llm/anthropic.ts:100`)
  return only the successful response; failed transport attempts carry no usage and are treated as unbilled. "Attempt"
  therefore means each reprompt attempt of `completeStructured`. The CI runner has no price book
  (`agent-runner/src/index.ts:39`): an attempt without `usage.cost` now makes the call's cost unknown (null, no source)
  instead of today's partial sum (`reviewer-core/src/llm/openrouter.ts:97-98`), which is what the spec's write-path
  flowchart prescribes. No WHAT change; stated so the owner knows CI runs may show "—" more often than today.
- **APD-AC12 at 0 decided:** the server flag follows the Definitions (`small_sample = decided < 5`, true at 0), while
  the display shows "—" without the marker at 0 decided (reference frame A, inventory I31) and APD-AC13 sorts "no
  decided finding" as its own tier. → The display adds "small sample" only for 1–4 decided; the server flag is kept as
  defined. No WHAT change.
- **Latency budget (NFR, R7):** the store loads every finding row of the window plus its previous span
  (`server/src/modules/agent-stats/repository.ts:90-124`); a 366-day window could hold ~10⁵ findings. → Measured in T12.
  Contingency if p95 > 800 ms: one aggregated triage query used by both endpoints (keeps D7); an index would need a
  second migration, which DC-3 rules out → back to the owner.
- **Shell GETs:** the app shell's `GET /repos/:id/pulls` syncs from GitHub (`server/CLAUDE.md`, Gotchas). It is outside
  the stats endpoints, so APD-AC27 (stats endpoints only) and APD-AC28 (GET only, no model call) still hold.

## HOW decisions
- Extend `server/src/modules/agent-stats/` (D7). `domain.ts` keeps triage, tasks, comparability and top lists; new pure
  files `domain/window.ts`, `domain/series.ts`, `domain/cost.ts`, `domain/figures.ts` hold the new rules — a separate
  stats module was rejected (two aggregation paths) (default, not questioned; caller's HOW default).
- Window parsing is one pure function `parseStatsWindow(query, now)` called by both routes before `getContext`; the
  service receives a typed `ResolvedWindow` and never re-validates (R6) — a Zod `superRefine` was rejected because it
  yields 422 and cannot read the clock (caller's HOW default + feasibility note).
- One function `agentFigures()` builds every per-agent figure for both the dashboard row and the Stats tab, so
  APD-AC18 holds by construction; T10 proves it over HTTP (caller's HOW default).
- The store loads `[previous_start, end)` once; run history, last run and the row's recent runs are derived from the
  window's runs. `recentRuns` and `lastRunByAgent` leave the port; `skillUsage`/`memoryUsage` gain an exclusive upper
  bound; `earliestRunAt` is added for `data_since` (default, not questioned).
- `CostSummary.total_usd` is computed as `billed_usd + estimated_usd`, so the invariant is exact; sums against SQL are
  compared within 1e-9 USD (default, not questioned).
- Cost source per call: reported amount per attempt when present, else the injected price book for that attempt; all
  reported → `provider`; any price-book part → `estimate`; any attempt with neither → cost null, no source. Per run:
  `provider` only when every call is `provider`, null when the run cost is null, else `estimate`. The rule lives in a
  pure reviewer-core helper `reviewer-core/src/llm/cost.ts` (default, not questioned).
- The column is plain nullable `text` typed with a Drizzle enum (`provider | estimate`), no CHECK constraint, because
  DC-3 allows only the column; values are enforced at the edges (TS type, artifact Zod enum) (default, not questioned).
- The artifact field is `cost_source?: 'provider' | 'estimate' | null`, `schema_version` stays 2; ingest stores it only
  when `cost_usd` is not null (default, not questioned; spec E10).
- The migration is generated with `pnpm db:generate` (TTY fallback `script -q /dev/null pnpm db:generate`); never edit
  applied migrations (caller's HOW default).
- Contracts change to their final shape in T1 (no transitional fields). Consequence: between T1 and the end of Phase 3
  `tsc` is red in files owned by later tasks (server `src/modules/agent-stats/**` until T4; client
  `src/app/agent-performance/**` and `src/app/agents/**` until T7/T8). Every task checks `tsc` filtered to its own paths;
  T12 requires every package fully green. Transitional optional fields were rejected: they would leave `?? []` code
  behind and a second contract edit (default, not questioned).
- Shared constants (`STATS_WINDOW_PRESETS`, `STATS_WINDOW_DEFAULT_DAYS`, `STATS_WINDOW_MAX_DAYS`,
  `SMALL_SAMPLE_MIN_DECIDED`) live in `@devdigest/shared` (`observability.ts`) so client and server cannot drift; the
  client's range rules mirror the server's in `client/src/lib/statsWindow.ts` (shared exports no functions today)
  (default, not questioned).
- Client state: window in the URL (`days=<n>` or `from=…&to=…`), sort in the URL on Agent Performance only (`sort`,
  `dir`, E14); an invalid URL window is treated as 30 days without rewriting the URL (no effect needed) (caller's HOW
  default for sort; rest default, not questioned).
- Query keys include the window's canonical query string; stale time stays 60 s; no `keepPreviousData`, so a changed
  window shows skeletons (APD-AC23, E19) (default, not questioned).
- Sync CI reuses `ciMutations.refresh()`; its `onSuccess` also invalidates `agentStatsQueries.all()` (cache logic stays
  in the options, DATA-2) (default, not questioned).
- Top-bar Refresh: `AppShell` gets an optional `onRefresh` prop passed into the shell context; Agent Performance passes
  its query's `refetch`, the agent editor page passes `useRefetchAgentStats()` (active per-agent stats queries only)
  while the Stats tab is open (default, not questioned).
- Shared UI pieces go to `client/src/components/<Name>/` (second consumer = two routes, STR-2): picker, caption, Sync
  CI, toolbar, empty-window state, accept rate, cost provenance, StatCard. `PeriodPicker` is deleted (caller's HOW
  default: reuse StatCard/AcceptRate, replace PeriodPicker).
- The dashboard table becomes a semantic `<table>`: `aria-sort` is only valid on column headers (default, not questioned).
- `Donut` (`@devdigest/ui`) gets an optional `center` prop (additive) for the donut centre totals (default, not questioned).
- All new UI strings are written once by T2 into `client/messages/en/agentPerformance.json`; later tasks treat the file
  as read-only (parallel safety) (default, not questioned).
- Screenshots are taken from a scratch database seeded by a throwaway script kept in the session scratchpad (not
  committed) with headless-Chrome CDP (default, not questioned).

## Affected modules & contracts
- **server `agent-stats`** — window parsing, one aggregation for row and Stats tab, cost summary/breakdowns with
  provenance, window-bounded reads, routes answer 400 `invalid_window`, one log line per request.
- **server `reviews`** — run executor stores the run's cost source; `completeAgentRun` gains `costSource`.
- **server `ci`** — ingest record carries the artifact's optional cost source; repository inserts it.
- **server adapters** — Anthropic/OpenAI results carry `costSource: 'estimate' | null`; `MockLLMProvider` gets a
  configurable source; `pricing.ts` gets a small `priceBookCost()` helper.
- **server db** — `agent_runs.cost_source` + migration `0019_*`.
- **reviewer-core** — `llm/cost.ts` (new), OpenRouter provider reports per-call source (+ injectable `fetch` for tests),
  `ReviewOutcome.costSource` and `calls[].costSource`.
- **agent-runner** — artifact writes `cost_source`; README note (DC-11).
- **client** — `lib/statsWindow.ts`, query factories and hooks with a window, shared components, AppShell `onRefresh`,
  Agent Performance view, Stats tab, agent card line, messages.
- **docs** — root `README.md` "Harness distribution" (DC-2), `agent-runner/README.md` (DC-11).
- **Contracts** (`server/src/vendor/shared` + byte-identical client copy, T1):
  - `contracts/observability.ts`: new `StatsWindowQuery`, `StatsWindow`, `CostSource`, `RunCostSource`, `CostSummary`,
    `SeverityBucket`, `SeriesPoint` and the four constants above; changed `AgentStats` (+`window`, `data_since`,
    `small_sample`, `cost`, `runs_series` replaces `runs_by_day`, `findings_by_bucket` replaces `findings_by_week`,
    `run_history[].cost_source`), `AgentRunRow` (+`cost_source`), `AgentStatsRow` (+`cost`, `small_sample`,
    `decided_prev`, `recent[].cost_source`), `AgentPerformance` (+`window`, `data_since`, `agent_count`,
    `deleted_agent_runs`, `runs_series` replaces `runs_by_day`, `totals`, `cost`; new `cost_by_agent` / `cost_by_model`
    item shapes; richer `most_active_agent`).
  - `adapters.ts`: `CompletionResult` and `StructuredResult` + `costSource: 'provider' | 'estimate' | null`.
  - `contracts/eval-ci.ts`: `CiResultArtifact.outcome.cost_source` optional.

## Architecture changes
- `server/src/modules/agent-stats/domain/window.ts` (domain ring, new): `parseStatsWindow`, `ResolvedWindow`,
  `toContractWindow`, series unit rule (≤ 2 days hour, ≤ 90 day, else week).
- `server/src/modules/agent-stats/domain/series.ts` (domain, new): `runsSeries`, `severityBuckets` (six equal parts of
  `[start, to + 1 day)`, `in_progress`, `upcoming`).
- `server/src/modules/agent-stats/domain/cost.ts` (domain, new): `runCostSource`, `costSummary`, `costByAgent` (keyed by
  agent id, deleted slice), `costByModel`, each slice with billed/estimated split.
- `server/src/modules/agent-stats/domain/figures.ts` (domain, new): `agentFigures`, `mostActiveAgent`, pooled totals.
- `server/src/modules/agent-stats/{ports,repository,mapper}.ts` (ports / driven infra): window-bounded reads,
  `costSource` on `StatsRun`, `earliestRunAt`.
- `server/src/modules/agent-stats/service.ts` (application): builds both responses from `ResolvedWindow` + store.
- `server/src/modules/agent-stats/routes.ts` (driving): permissive query → `parseStatsWindow` → `getContext` → one
  service call → log line.
- `reviewer-core/src/llm/cost.ts` (engine, pure, new); `reviewer-core/src/llm/openrouter.ts`, `src/review/run.ts`.
- `client/src/components/{StatsWindowPicker,StatsWindowCaption,SyncCiButton,StatsToolbar,StatsEmptyWindow,CostProvenance}/`
  (new, client components); `client/src/lib/statsWindow.ts` (pure, no `'use client'`).

```mermaid
flowchart LR
  subgraph Client
    AP["Agent Performance view"] --> TB["StatsToolbar: caption, Sync CI, picker"]
    ST["Stats tab"] --> TB
    TB --> Q["agentStatsQueries with window"]
  end
  Q -->|"GET days or from+to"| R["agent-stats routes: parseStatsWindow"]
  R -->|"400 invalid_window"| Q
  R --> S["AgentStatsService"]
  S --> D["domain: window, series, cost, figures"]
  S --> P["StatsStore port"]
  P --> DB[("agent_runs.cost_source, findings, traces")]
  subgraph WritePath["Cost source write path"]
    OR["reviewer-core OpenRouter + llm/cost.ts"] --> RO["ReviewOutcome.costSource"]
    AD["server Anthropic / OpenAI adapters"] --> RO
    RO --> EX["reviews run-executor"]
    RN["agent-runner artifact cost_source"] --> IN["ci ingest record"]
  end
  EX --> DB
  IN --> DB
```

```mermaid
flowchart LR
  T1["T1 contracts + write path"] --> T4["T4 server read side"]
  T1 --> T5["T5 client window layer"]
  T1 --> T6["T6 client figure display"]
  T2["T2 messages"] --> T5
  T2 --> T6
  T5 --> T7["T7 Agent Performance view"]
  T6 --> T7
  T5 --> T8["T8 Stats tab"]
  T6 --> T8
  T4 --> T9["T9 server integration tests"]
  T4 --> T10["T10 parity test APD-AC18"]
  T7 --> T11["T11 security review"]
  T8 --> T11
  T9 --> T11
  T3["T3 docs"] --> T12["T12 verification + screenshots"]
  T10 --> T12
  T11 --> T12
```

## Phased tasks

### Phase 1 — Contracts, write path, catalogue, docs   (runs: parallel: T1 ∥ T2 ∥ T3)
- **T1 — Shared contracts, migration and the cost-source write path**
  - **Satisfies:** APD-AC20 · support (T4–T10 compile against these shapes; APD-AC21's provenance data starts here)
  - **Action:**
    1. `server/src/vendor/shared/contracts/observability.ts`: add the constants and the new schemas listed under
       Affected modules & contracts exactly as the spec's Contracts section shapes them (`StatsWindowQuery`:
       `days ∈ {'1','7','30','90'}` optional, `from`/`to` `YYYY-MM-DD` optional — format level only); change
       `AgentStats`, `AgentRunRow`, `AgentStatsRow` (incl. `decided_prev: int`, see Feasibility), `AgentPerformance`;
       remove `runs_by_day` and `findings_by_week`; keep `StatPoint` (still used by `trend`).
    2. `server/src/vendor/shared/adapters.ts`: `costSource: 'provider' | 'estimate' | null` on `CompletionResult` and
       `StructuredResult`. `contracts/eval-ci.ts`: `outcome.cost_source: z.enum(['provider','estimate']).nullable().optional()`.
    3. Mirror the three files to `client/src/vendor/shared/` byte for byte (`/sync-shared` procedure).
    4. `server/src/db/schema/runs.ts`: `costSource: text('cost_source', { enum: ['provider', 'estimate'] })` (nullable)
       with a doc comment; `cd server && pnpm db:generate` → one new `0019_*.sql` with only
       `ALTER TABLE "agent_runs" ADD COLUMN "cost_source" text;`, its snapshot and one journal entry (`/db-change` steps 1–2).
    5. `reviewer-core/src/llm/cost.ts` (new, pure): `callCost(attempts, model, estimateCost?)` and `runCost(calls)` per
       the HOW rule. `reviewer-core/src/llm/openrouter.ts`: collect per-attempt `{ reportedUsd, tokensIn, tokensOut }`,
       return `costUsd` + `costSource` from `callCost`; add option `fetch?: typeof fetch` passed to `new OpenAI()` (tests
       only; keeps the engine free of globals). `reviewer-core/src/review/run.ts`: `calls[].costSource`,
       `ReviewOutcome.costSource` from `runCost`. Export nothing new from `index.ts` unless a type is needed.
    6. `server/src/adapters/llm/pricing.ts`: `priceBookCost(model, tokensIn, tokensOut) → { costUsd, costSource }`
       (`'estimate'` when priced, null otherwise); use it in `anthropic.ts` and `openai.ts` (`complete` and
       `completeStructured`). `server/src/adapters/mocks.ts`: `MockLLMProvider` option `costSource` (default
       `'estimate'`) returned with the fixed `costUsd`.
    7. `server/src/modules/reviews/repository/run.repo.ts` + `repository.ts`: `completeAgentRun` accepts
       `costSource?: 'provider' | 'estimate' | null` and writes it; `run-executor.ts` passes `outcome.costSource` on
       success (failure/cancel paths keep null).
    8. `server/src/modules/ci/domain/ingest-record.ts`: `agentRun.costSource = outcome.cost_usd === null ? null :
       outcome.cost_source ?? null`; `server/src/modules/ci/repository.ts` inserts it.
    9. `agent-runner/src/artifact.ts`: input `costSource`, writes `cost_source`; `agent-runner/src/run.ts` passes
       `outcome.costSource` (failure path null). Rebuild `dist/` with `pnpm build`.
    10. Tests: `reviewer-core/test/cost.test.ts` (new), `reviewer-core/test/openrouter.test.ts` (new, fake `fetch`
        returning chat-completion JSON with/without `usage.cost`), extend `reviewer-core/test/run.test.ts`,
        `server/test/adapters.test.ts`, `server/test/ci-domain.test.ts`, `agent-runner/src/artifact.test.ts`,
        `agent-runner/src/run.test.ts`.
  - **Module:** server · reviewer-core · agent-runner · client (shared mirror only)
  - **Type:** backend + core
  - **Skills to use:** onion-architecture, zod, drizzle-orm-patterns, postgresql-table-design, typescript-expert,
    unit-testing; `/sync-shared` and `/db-change` (steps 1–2 only) procedures
  - **Owned paths:** `server/src/vendor/shared/contracts/observability.ts`, `server/src/vendor/shared/contracts/eval-ci.ts`,
    `server/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/contracts/observability.ts`,
    `client/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/adapters.ts`,
    `server/src/db/schema/runs.ts`, `server/src/db/migrations/0019_*.sql`, `server/src/db/migrations/meta/0019_snapshot.json`,
    `server/src/db/migrations/meta/_journal.json` (append one entry only), `reviewer-core/src/llm/cost.ts`,
    `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`,
    `reviewer-core/test/cost.test.ts`, `reviewer-core/test/openrouter.test.ts`, `reviewer-core/test/run.test.ts`,
    `server/src/adapters/llm/pricing.ts`, `server/src/adapters/llm/anthropic.ts`, `server/src/adapters/llm/openai.ts`,
    `server/src/adapters/mocks.ts`, `server/test/adapters.test.ts`, `server/src/modules/reviews/run-executor.ts`,
    `server/src/modules/reviews/repository/run.repo.ts`, `server/src/modules/reviews/repository.ts`,
    `server/src/modules/ci/domain/ingest-record.ts`, `server/src/modules/ci/repository.ts`, `server/test/ci-domain.test.ts`,
    `agent-runner/src/artifact.ts`, `agent-runner/src/run.ts`, `agent-runner/src/artifact.test.ts`,
    `agent-runner/src/run.test.ts`
  - **Depends-on:** none
  - **Risk:** high (contract fan-out across four packages; migration)
  - **Known gotchas:**
    - `pnpm db:generate` needs a TTY; run `script -q /dev/null pnpm db:generate` and read the SQL; never hand-write a
      migration or its `when` (the migrator skips older `when` values) (`server/INSIGHTS.md` 2026-12-20 ×2). Migration
      numbers are per branch: if another branch merges a 0019 first, delete this one (SQL + snapshot + journal entry)
      and regenerate (`server/INSIGHTS.md` 2026-11-29).
    - Do not run `pnpm db:migrate` on the shared dev DB; integration tests migrate their own testcontainer, T12 uses a
      scratch DB (`server/INSIGHTS.md` 2026-12-06 migration-state entry).
    - Tests are outside every tsconfig (server, reviewer-core, agent-runner): after a `vendor/shared` or reviewer-core
      change run the server unit suite and agent-runner's vitest + build, not only typechecks (root `INSIGHTS.md`
      2026-12-06, 2026-12-20). `agent-runner/dist/` is gitignored and goes stale silently.
    - Zod strips unknown keys: a field missing from `CiResultArtifact` disappears without error, so add `cost_source`
      to the schema before the runner writes it (`server/INSIGHTS.md` 2026-12-20 `toMemoryEntry` entry).
    - `usage.cost` is absent from the OpenAI SDK types; keep the narrow cast (`reviewer-core/src/llm/openrouter.ts:97`).
      reviewer-core stays pure: the `fetch` option is the only injection, no `process.env`.
    - The server adapters keep the SDK client private; tests swap it via a cast
      (`Object.assign(provider as unknown as { client: unknown }, { client: fake })`) instead of widening the constructor.
    - Expected red window (do not fix in T1): server `tsc` errors under `src/modules/agent-stats/` and failing
      `test/agent-stats-*.test.ts` until T4; client `tsc` errors under `src/app/agent-performance/` and `src/app/agents/`
      until T6–T8.
  - **Acceptance:**
    - `cd reviewer-core && npm run typecheck && npx vitest run --maxWorkers=2 --minWorkers=1` green, incl.
      `test/cost.test.ts` › "provider when every attempt reported the charge", "estimate when one attempt lacks
      usage.cost", "estimate from the price book only", "unknown cost and no source when an attempt has no price",
      `test/openrouter.test.ts` › "reports provider / estimate / null per call through the injected fetch",
      `test/run.test.ts` › "run cost source: provider only when every call is provider, null when the cost is unknown".
    - `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' --exclude 'test/agent-stats-*' --maxWorkers=2 --minWorkers=1`
      green, incl. `test/adapters.test.ts` › "Anthropic and OpenAI adapters mark price-book cost as estimate, null
      without a price" and `test/ci-domain.test.ts` › "buildIngestRecord keeps the artifact's cost_source; none without
      the field or without a cost; an unknown cost_source fails CiResultArtifact".
    - `cd server && pnpm typecheck 2>&1 | grep 'error TS' | grep -v '^src/modules/agent-stats/'` prints nothing;
      `pnpm arch:check` reports no new violation.
    - `cd agent-runner && pnpm typecheck && pnpm exec vitest run --maxWorkers=2 --minWorkers=1 && pnpm build` green,
      incl. `src/artifact.test.ts` › "writes cost_source from the review outcome; null on a failed run".
    - `diff -r server/src/vendor/shared client/src/vendor/shared` prints nothing.
    - `cd client && pnpm typecheck 2>&1 | grep 'error TS' | grep -vE '^src/app/(agent-performance|agents)/'` prints nothing.
    - The new SQL file contains only the one `ALTER TABLE … ADD COLUMN "cost_source" text;`; `git status --short
      server/src/db/migrations` lists only the new SQL, the new snapshot and `_journal.json` (DC-3).

- **T2 — Client message catalogue for both screens**
  - **Satisfies:** support (T5–T8 read every string from here; NFR i18n)
  - **Action:** In `client/messages/en/agentPerformance.json` add the groups and keys below and change the three labels
    marked "change" (E1). Keep every existing key (obsolete ones are removed by T12 after the screens move). Exact key
    names may be adjusted, but every group must exist; T5–T8 read the file as written. ICU only: plural with
    `{count, plural, one {# …} other {# …}}`, no other braces or angle-bracket words in plain text.
    - `window`: `preset` "{days, plural, one {# day} other {# days}}", `custom` "Custom range", `from` "From", `to` "To",
      `apply` "Apply", `cancel` "Cancel", `button` "Period: {label}", `range` "{start} – {end}", `now` "now",
      `dayStart` "{date} 00:00 UTC", `caption` "{label} · {range}", `dataSince` "No data before {date}",
      `invalid.date` "Enter a real date as YYYY-MM-DD", `invalid.order` "To is before From",
      `invalid.future` "To is after today (UTC)", `invalid.tooLong` "A range can cover at most 366 days".
    - `sync`: `button` "Sync CI", `busy` "Syncing CI…", `result` "{count, plural, =0 {0 new CI runs} one {# new CI run}
      other {# new CI runs}}", `skipped` "Skipped: {rejected} rejected · {missing} without artifact · {expired} expired ·
      {github} GitHub errors", `degraded` "CI sync degraded: {message}", `error` "Sync CI failed: {message}".
    - `provenance`: `billed` "billed", `estimated` "estimated", `estimatedShort` "est.", `split` "billed {billed} ·
      estimated {estimated}", `unrecorded` "{count, plural, one {# run} other {# runs}} · source not recorded",
      `runUnrecorded` "est. · source not recorded", `info` "About cost provenance", `explain` "“billed” is the charge the
      provider reported at call time; DevDigest does not reconcile it with provider invoices. “estimated” comes from the
      DevDigest price book; runs stored before sources were recorded count as estimated.", `withoutCost`
      "{count, plural, one {# run} other {# runs}} without cost".
    - `acceptRate`: `value` "{percent}% ({accepted}/{decided})", `smallSample` "small sample", `basedOn`
      "based on {count, plural, one {# studio finding} other {# studio findings}}", `undecided` "{count} undecided".
    - `empty`: `noAgentsTitle` "No agents yet", `noAgentsBody` "Create a reviewer agent to compare how it performs.",
      `createAgent` "Create an agent", `noRunsTitle` "No runs in {caption}", `noRunsBody` "Pick a longer period to see
      earlier runs.", `show90` "Show 90 days", `customRange` "Custom range".
    - `summary`: change `totalRuns` → "TOTAL RUNS", `totalCost` → "TOTAL COST"; add `noHistory` "Not enough history to
      compare", `runsSeries` "Runs per {unit}: {values}", `mostActiveRuns` "{count, plural, one {# run} other {# runs}}".
    - `table`: change `runs` → "RUNS"; add `sortBy` "Sort by {column}", `noRuns` "No runs in this period",
      `deletedNote` "Includes {count, plural, one {# run} other {# runs}} of deleted agents".
    - `cost`: add `noCost` "No cost recorded in this period", `centre` "Total cost", `sliceEstimated` "{label} · est.".
    - `statsTab`: add `skillsCaption` "Share of runs where the model applied the skill", `memoryCaption` "Share of runs
      where this entry was pulled into the prompt", `noMemoryInPeriod` "No memory pulled in this period",
      `findingsInPeriod` "{count, plural, one {# finding} other {# findings}} in period", `bucket` "{label}: {range}",
      `inProgress` "in progress", `upcoming` "upcoming", `bucketValues` "{label} {range}: {critical} critical,
      {warning} warning, {suggestion} suggestion", `categoryCentre` "{count, plural, one {# finding} other
      {# findings}}", `categoryLegend` "{count} · {percent}%", `smallSample` "small sample", `noRunsInWindow` (same
      text as `empty.noRunsTitle`).
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (i18n placement), next-best-practices
  - **Owned paths:** `client/messages/en/agentPerformance.json`
  - **Depends-on:** none
  - **Risk:** low
  - **Known gotchas:** ICU messages: a `{` or `<word>` in plain text throws `IntlError` at render and vitest only logs it
    to stderr (`client/INSIGHTS.md` 2026-12-14). A group named like an existing leaf key is a duplicate JSON key and the
    last one wins silently (`client/INSIGHTS.md` 2026-12-20, `ci.json`).
  - **Acceptance:** `cd client && python3 -I -c "import json,sys;[json.load(open(f),object_pairs_hook=lambda p,f=f:(len(p)==len({k for k,_ in p}) or print(f,'duplicate key in',[k for k,_ in p])) and dict(p)) for f in sys.argv[1:]]" messages/en/agentPerformance.json`
    prints nothing; every message parses as ICU: `node -e "const {parse}=require('@formatjs/icu-messageformat-parser');const m=require('./messages/en/agentPerformance.json');const walk=(o,k)=>{for(const [kk,v] of Object.entries(o)){const key=k?k+'.'+kk:kk;if(typeof v==='string'){try{parse(v)}catch(e){console.log(key,e.message)}}else walk(v,key)}};walk(m,'')"`
    prints nothing (verified to run in this tree on 2026-12-27); every group listed above exists (one `python3 -I -c`
    key check over the JSON).

- **T3 — Docs: harness distribution note and runner cost-source note**
  - **Satisfies:** support (Delivery checks DC-2 and DC-11; no AC)
  - **Action:** Root `README.md`: a short "Harness distribution" section pointing to the plugin marketplace repository
    `PolishchukViacheslav/dev-digest-ai-marketplace`, where the spec-driven workflow agents are published as Claude Code
    plugins (D8). `agent-runner/README.md`: document the optional artifact field `outcome.cost_source`
    (`provider` = OpenRouter reported the charge for every attempt; `estimate` never written by this runner because it
    has no price book; null = cost unknown) and that repositories exported before this change report "source not
    recorded" until "Update CI config" ships the new runner (DC-11, R4).
  - **Module:** repo root + agent-runner (docs only)
  - **Type:** docs
  - **Skills to use:** none beyond the repo's doc conventions (`doc-writer` style)
  - **Owned paths:** `README.md`, `agent-runner/README.md`
  - **Depends-on:** none
  - **Risk:** low
  - **Known gotchas:** none
  - **Acceptance:** `grep -n "dev-digest-ai-marketplace" README.md` finds the new section; `grep -n "cost_source" agent-runner/README.md`
    and `grep -n "source not recorded" agent-runner/README.md` find the note; Markdown renders (no broken table).

### Phase 2 — Server read side and client building blocks   (runs: parallel: T4 ∥ T5 ∥ T6)
- **T4 — Server: window resolution, one aggregation, cost provenance, routes**
  - **Satisfies:** APD-AC5, APD-AC8, APD-AC9, APD-AC10, APD-AC12, APD-AC18, APD-AC19, APD-AC21, APD-AC22, APD-AC27
    (server side of each; also feeds APD-AC6 `data_since` and APD-AC7 totals)
  - **Action:**
    1. `constants.ts`: drop `STATS_PERIODS`/`WEEKLY_BARS`, re-export the shared window constants, add
       `SEVERITY_BUCKETS = 6`, keep `RUN_HISTORY_LIMIT`, `RECENT_RUNS_LIMIT`, labels.
    2. `domain/window.ts`: `parseStatsWindow(query: { days?, from?, to? } (string or string[]), now)` →
       `ResolvedWindow { kind, presetDays, days, from, to, start, end, endsNow, previousStart, nominalEnd, seriesUnit,
       now }` or throws `AppError('invalid_window', <rule>, 400, { param })`. Rules (APD-AC5): no param → 30 days;
       `days` must match `^(1|7|30|90)$`; `days` with `from`/`to`, `from` without `to` (and the reverse), a repeated
       param, a malformed or unreal date, `from > to`, `to > today (UTC)`, `to − from + 1 > 366` → 400. Preset: `from =
       today − (days − 1)`, `to = today`. `end` = `now` when `to` is today, else `to + 1 day 00:00 UTC`;
       `previousStart = start − (end − start)` (E2). `toContractWindow(w)` → `StatsWindow`.
    3. `domain/series.ts`: `runsSeries(runs, w)` (hour/day buckets from `start`; week buckets start at `start` then at
       each following UTC Monday; buckets starting after `now` omitted; ≤ 48 / ≤ 90 / ≤ 54 points);
       `severityBuckets(findings, w)` = six equal parts of `[start, nominalEnd)` with `in_progress` / `upcoming` (E5).
    4. `domain/cost.ts`: `runCostSource(run)` → `provider | estimate | unrecorded | null`; `costSummary(runs)` →
       `CostSummary` (`total = billed + estimated`, basis rule, counts); `costByAgent(runs, agents)` → one slice per
       agent id labelled by current name, one `agent_id: null` "Deleted agent" slice; `costByModel(runs)` with
       "Unknown model"; each slice has `usd`, `billed_usd`, `estimated_usd`; slices skip runs of unknown cost.
    5. `domain/figures.ts`: `agentFigures({ runs, prevRuns, findings, prevFindings })` → runs, local/CI split, `cost`,
       avg cost (= `cost.avg_usd`), avg duration, accepted/dismissed/pending, decided, accept rate, `small_sample`
       (decided < 5), previous accept rate, `decided_prev`, previous avg cost, last run in the window, task set;
       `mostActiveAgent(rows)` (most runs, ties by name A–Z, existing agents only, none without runs); pooled `totals`
       over all studio findings of the window incl. deleted agents.
    6. `ports.ts` / `repository.ts` / `mapper.ts`: `StatsRunQuery { agentId?, since, until }` (until exclusive);
       `StatsRun.costSource`; `skillUsage`/`memoryUsage(ws, agentId, { since, until })`; `earliestRunAt(ws, agentId?)`;
       remove `recentRuns` and `lastRunByAgent`. Every query keeps its `workspace_id` filter.
    7. `service.ts`: `stats(ws, agentId, window)` and `performance(ws, window)` build the changed contracts from
       `agentFigures` (row and Stats tab call the same function), `run_history` = newest ≤ 20 runs of the window with
       `cost_source`, `findings_by_bucket`, `runs_series`, `data_since`, `deleted_agent_runs`, `agent_count`, `totals`,
       `cost_total_prev_usd` over the previous span; `agents` lists every agent (by name; the client sorts).
    8. `routes.ts`: querystring schema = three optional `string | string[]`; handler: `parseStatsWindow(request.query,
       new Date())` → `getContext` → one service call; then one `request.log.info({ endpoint, window_kind, days, agents,
       runs, duration_ms })` line (NFR Observability; no names, no costs).
    9. Tests (unit, no Docker): new `server/test/agent-stats-window.test.ts`, new `server/test/agent-stats-cost.test.ts`,
       update `server/test/agent-stats-domain.test.ts`, `server/test/agent-stats-service.test.ts`,
       `server/test/agent-stats-route.test.ts` (the 422 test becomes the 400 test).
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert,
    unit-testing
  - **Owned paths:** `server/src/modules/agent-stats/constants.ts`, `server/src/modules/agent-stats/domain.ts`,
    `server/src/modules/agent-stats/domain/window.ts`, `server/src/modules/agent-stats/domain/series.ts`,
    `server/src/modules/agent-stats/domain/cost.ts`, `server/src/modules/agent-stats/domain/figures.ts`,
    `server/src/modules/agent-stats/ports.ts`, `server/src/modules/agent-stats/repository.ts`,
    `server/src/modules/agent-stats/mapper.ts`, `server/src/modules/agent-stats/service.ts`,
    `server/src/modules/agent-stats/routes.ts`, `server/src/modules/agent-stats/wiring.ts`,
    `server/test/agent-stats-window.test.ts`, `server/test/agent-stats-cost.test.ts`,
    `server/test/agent-stats-domain.test.ts`, `server/test/agent-stats-service.test.ts`,
    `server/test/agent-stats-route.test.ts`
  - **Depends-on:** T1
  - **Risk:** high (semantics of every stats figure change; parity relies on it)
  - **Known gotchas:**
    - Raw `db.execute(sql…)` does not serialise `Date`: pass `${d.toISOString()}::timestamptz` (applies to the new
      `until` bound of the skill/memory queries) (`server/INSIGHTS.md` 2026-12-20; `repository.ts:139-150`).
    - Service tests freeze only `Date` (`vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`); with a frozen
      clock "latest" ties keep insertion order — advance the clock between runs when order matters
      (`server/INSIGHTS.md` 2026-12-14).
    - New test files are outside `tsconfig`: check them once with a throwaway tsconfig in the session scratchpad that
      `extends` `server/tsconfig.json` and includes `server/test/agent-stats-*.ts`; delete nothing in `server/`
      (`server/INSIGHTS.md` 2026-12-20 MockGitHubClient entry).
    - Judge layering of this module with `pnpm -s exec depcruise src/modules/agent-stats --config .dependency-cruiser.cjs
      --max-depth 1 --no-ignore-known`; `wiring.ts → container` shows a known type-only `no-circular` warning
      (`server/INSIGHTS.md` 2026-11-29 ×2). With symlinked `node_modules` in a worktree, baseline matching of npm edges
      can misreport (root `INSIGHTS.md` 2026-11-29).
    - Deleted agents: `agent_runs.agent_id` is set null on delete (`server/src/db/schema/runs.ts:15`); treat null (or an
      id not in the agent list) as deleted.
    - `findings_by_category` and the accept rate keep decision Q5: only studio findings can be decided; CI findings are
      undecided (`domain.ts:134-148`).
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/agent-stats-window.test.ts test/agent-stats-cost.test.ts test/agent-stats-domain.test.ts test/agent-stats-service.test.ts test/agent-stats-route.test.ts --maxWorkers=2 --minWorkers=1`
      green, incl.:
      `agent-stats-window.test.ts` › "no parameter means 30 days ending today", "presets cover whole UTC days with an
      inclusive start and an exclusive end", "1-day and 366-day custom ranges", "a window that includes today ends at
      the request time", "the previous span has the same length immediately before the start", "rejects days=14, days
      with from, from without to, To before From, To after today, 367 days, an unreal date and a repeated parameter
      with invalid_window naming the parameter", "series unit and bucket counts (≤ 48 hours, ≤ 90 days, ≤ 54 weeks)",
      "six equal severity parts with in_progress and upcoming";
      `agent-stats-cost.test.ts` › "CostSummary all-billed, mixed, all-estimated and source-not-recorded with exact
      invariants", "runs without cost are counted, never $0", "by-agent slices keyed by agent id keep same-name agents
      apart; one Deleted agent slice; Unknown model";
      `agent-stats-domain.test.ts` › "small_sample is false at 5 decided and true at 4", "most-active agent: most runs,
      ties A–Z, a deleted agent with more runs is never named, none without runs";
      `agent-stats-service.test.ts` › "stats and the agent's performance row come from one aggregation and match field by
      field", "run history and last run stay inside the window", "runs_total = Σ rows + deleted_agent_runs; totals pool
      deleted agents' findings", "responses validate against AgentStats / AgentPerformance";
      `agent-stats-route.test.ts` › "both routes answer 400 invalid_window with details.param before touching the DB".
    - `cd server && pnpm typecheck` is clean; `pnpm exec vitest run --exclude '**/*.it.test.ts' --maxWorkers=2 --minWorkers=1`
      green; `pnpm arch:check` reports no new violation.

- **T5 — Client window layer: URL state, data layer, picker, caption, Sync CI, toolbar, empty-window state**
  - **Satisfies:** APD-AC1, APD-AC2, APD-AC3, APD-AC4, APD-AC6, APD-AC29 · support (APD-AC14, APD-AC25, APD-AC28 views
    in T7/T8)
  - **Action:**
    1. `client/src/lib/statsWindow.ts` (pure, no `'use client'`): `StatsWindowParam = { days: 1|7|30|90 } | { from, to }`,
       `DEFAULT_STATS_WINDOW`, `CARD_STATS_WINDOW` (30 days, DC-6), `todayUtc(now)`, `validateCustomRange(from, to,
       today)` → `'date' | 'order' | 'future' | 'tooLong' | null` (same rules as the server, shared constants),
       `parseWindowSearchParams(search, today)` (invalid → default), `windowSearchParams(param)` (writes `days` or
       `from`+`to`, removing the other form), `windowQueryString(param)`, `formatUtcDay(iso, withYear?)` (one UTC
       formatter, year shown only when not the current UTC year), `pickerLabel(param)` and `captionParts(window:
       StatsWindow)` for "30 days · Nov 28 – now", "1 day · Dec 27 00:00 UTC – now", "Dec 1 – Dec 10",
       "Dec 1 – now".
    2. Data layer: `client/src/lib/queries/agentStatsQueries.ts` → `agent(agentId, window)`, `performance(window)` (keys
       carry `windowQueryString`); hooks `useGetAgentStats(agentId, window)`, `useGetAgentPerformance(window)`,
       `useGetAgentPerformanceRow(agentId)` (uses `CARD_STATS_WINDOW`), new `useStatsWindowParam()` (reads
       `useSearchParams`, writes with `router.replace(pathname + '?' + params, { scroll: false })`, keeping `tab`,
       `trace`, `sort`, `dir`), new `useRefetchAgentStats()` (refetches active per-agent stats queries, key from the
       factory). `client/src/lib/queries/ciMutations.ts`: `refresh().onSuccess` also invalidates
       `agentStatsQueries.all()`.
    3. Components (each with a test next to it): `StatsWindowPicker` (button named by the active choice; panel with
       1 / 7 / 30 / 90 days checked state and "Custom range" → From/To `type="date"` fields with labels, inline rule text
       via `aria-describedby`, Apply disabled while invalid, Cancel; Escape closes and returns focus; controlled
       `open`/`onOpenChange` and `initialView: 'presets' | 'custom'` so an empty state can open the custom form;
       `position: fixed` panel); `StatsWindowCaption` (caption + "No data before <date>" when `data_since > start`);
       `SyncCiButton` (one `useRefreshCi` mutation, busy state, ignores clicks while pending, outcome line or degraded
       message, inline `role="alert"` error on failure); `StatsToolbar` (caption · Sync CI · picker, used by both
       screens); `StatsEmptyWindow` (empty state "No runs in <caption>" + one action: "Show 90 days", or "Custom range"
       when `window.days ≥ 90`).
    4. `client/src/components/app-shell/AppShell.tsx` + `hooks/useShellContext.ts`: optional `onRefresh` prop → shell
       context (shows the top-bar Refresh, E17).
    5. APD-AC1 test: `client/src/vendor/ui/shell/Sidebar.test.tsx` renders the sidebar with
       `activeKeyFor(new URL('http://x/agent-performance?days=1').pathname)` and asserts the GLOBAL "Agent Performance"
       link, `aria-current="page"`, weight 600 and the accent icon colour.
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, react-testing-library,
    typescript-expert, zod (shared constants as values)
  - **Owned paths:** `client/src/lib/statsWindow.ts`, `client/src/lib/statsWindow.test.ts`,
    `client/src/lib/queries/agentStatsQueries.ts`, `client/src/lib/queries/ciMutations.ts`,
    `client/src/lib/hooks/useGetAgentStats.ts`, `client/src/lib/hooks/useGetAgentPerformance.ts`,
    `client/src/lib/hooks/useGetAgentPerformanceRow.ts`, `client/src/lib/hooks/useStatsWindowParam.ts`,
    `client/src/lib/hooks/useStatsWindowParam.test.tsx`, `client/src/lib/hooks/useRefetchAgentStats.ts`,
    `client/src/components/StatsWindowPicker/**`, `client/src/components/StatsWindowCaption/**`,
    `client/src/components/SyncCiButton/**`, `client/src/components/StatsToolbar/**`,
    `client/src/components/StatsEmptyWindow/**`, `client/src/components/app-shell/AppShell.tsx`,
    `client/src/components/app-shell/hooks/useShellContext.ts`, `client/src/vendor/ui/shell/Sidebar.test.tsx`
  - **Depends-on:** T1, T2
  - **Risk:** medium
  - **Known gotchas:**
    - `useRouter` from `next/navigation` throws in vitest without the app router (`useSearchParams`/`usePathname`
      return null); tests mock `next/navigation` as `AgentPerformanceView.test.tsx:12-16` does (`client/INSIGHTS.md`
      2026-12-20 RunTraceSlot entry).
    - user-event keyboard tests hang under `vi.useFakeTimers()`; fake only `Date` (`toFake: ['Date']`) for "today"
      (`client/INSIGHTS.md` 2026-11-29).
    - A picker panel inside a card with `overflow: hidden` gets clipped; use the `AgentPicker` pattern (`position:
      fixed`, coordinates from the trigger, mounted only while open) (`client/INSIGHTS.md` 2026-12-20).
    - Biome: labelled skeletons need `role="status"`; `autoFocus` trips `noAutofocus` (move focus from a ref);
      `export` in a test file is an error; run `pnpm lint` before handing off (`client/INSIGHTS.md` 2026-11-29,
      2026-12-13, 2026-12-20).
    - `tsc` includes tests with `noUncheckedIndexedAccess` and `noPropertyAccessFromIndexSignature`: index arrays with
      `?.`, destructure parsed objects (`client/INSIGHTS.md` 2026-11-29, 2026-12-14).
    - Shared zod values import fine from `@devdigest/shared` (the old type-only note is stale) (`client/INSIGHTS.md`
      2026-11-29). Do not put `'use client'` on `statsWindow.ts` or the query factory (NXT-1).
    - `ciMutations.refresh` already has `meta: { inlineError: true }`; keep it so a failure shows only the inline error.
    - Expected red window: errors under `src/app/agent-performance/` and `src/app/agents/` until T6–T8.
  - **Acceptance:**
    - `cd client && pnpm exec vitest run src/lib/statsWindow.test.ts src/lib/hooks/useStatsWindowParam.test.tsx src/components/StatsWindowPicker src/components/StatsWindowCaption src/components/SyncCiButton src/components/StatsEmptyWindow src/vendor/ui/shell/Sidebar.test.tsx --maxWorkers=2 --minWorkers=1`
      green with no `IntlError` on stderr, incl.:
      `statsWindow.test.ts` › "round-trips presets and custom ranges through URL params, replacing the other form",
      "rejects an unparseable date, To before From, To after today (UTC) and more than 366 days", "an invalid URL window
      falls back to 30 days", "captions for a preset, 1 day, a past custom range and a custom range ending today";
      `useStatsWindowParam.test.tsx` › "writes days or from/to and keeps tab, trace, sort and dir";
      `StatsWindowPicker.test.tsx` › "offers 1, 7, 30, 90 days and Custom range with labelled From/To, Apply and Cancel,
      the active choice checked and named on the button", "names the broken rule next to the fields and disables
      Apply", "Escape closes and returns focus";
      `StatsWindowCaption.test.tsx` › "adds No data before <date> only when data_since is after the window start";
      `SyncCiButton.test.tsx` › "sends one POST while busy and ignores further clicks, then shows the outcome or the
      degraded message; a failure shows the error inline";
      `StatsEmptyWindow.test.tsx` › "names the window and offers Show 90 days, or Custom range at 90 days or more";
      `Sidebar.test.tsx` › "Agent Performance is listed in GLOBAL and active on /agent-performance with and without
      window parameters".
    - `cd client && pnpm typecheck 2>&1 | grep 'error TS' | grep -E '^src/(lib/(statsWindow|queries/agentStatsQueries|queries/ciMutations|hooks/(useGetAgentStats|useGetAgentPerformance|useStatsWindowParam|useRefetchAgentStats))|components/(StatsWindowPicker|StatsWindowCaption|SyncCiButton|StatsToolbar|StatsEmptyWindow|app-shell)|vendor/ui/shell/Sidebar)'`
      prints nothing (own paths; T6 runs at the same time); `pnpm exec biome lint src/lib/statsWindow.ts src/lib/statsWindow.test.ts src/lib/queries src/lib/hooks src/components/StatsWindowPicker src/components/StatsWindowCaption src/components/SyncCiButton src/components/StatsToolbar src/components/StatsEmptyWindow src/components/app-shell src/vendor/ui/shell/Sidebar.test.tsx`
      clean.

- **T6 — Client figure display: accept rate, cost provenance, StatCard, Donut centre, agent card line**
  - **Satisfies:** APD-AC12, APD-AC21, APD-AC22 (shared display pieces) · support (APD-AC7, APD-AC9, APD-AC10,
    APD-AC19 in T7/T8)
  - **Action:**
    1. `client/src/lib/agentStats.ts`: remove the period helpers (`STATS_PERIODS`, `StatsPeriod`, `parseStatsPeriod`,
       `DEFAULT_PERFORMANCE_PERIOD`, `RECENT_PERIOD`; replaced by `statsWindow.ts`); add `decidedOf`, `isSmallSample`
       (1 ≤ decided < `SMALL_SAMPLE_MIN_DECIDED`, see Feasibility), keep colours/format helpers; update
       `agentStats.test.ts`.
    2. `client/src/components/AcceptRate/`: `AcceptRate` renders "<x>% (<accepted>/<decided>)" green ≥ 60 % / amber
       below, "—" at 0 decided, a "small sample" text badge for 1–4 decided, optional `trailing` (trend arrow); new
       `AcceptRateBasedOn` ("based on <N> studio findings", undecided count in `title` and screen-reader text, E8);
       remove `AcceptRateDenominator.tsx` / `AcceptRateValue.tsx` once nothing in owned paths imports them.
    3. `client/src/components/CostProvenance/` (new): `CostProvenance` (from a `CostSummary`: "billed" or "estimated"
       badge, the billed/estimated split when mixed, "source not recorded" count, an info button whose explanation
       shows on hover and on focus via `aria-describedby`; `variant: 'full' | 'compact'` — compact = "billed"/"est.",
       E11), `RunCostSource` (per run: billed / est. / est. · source not recorded / nothing for null),
       `RunsWithoutCost` ("<n> runs without cost", hidden at 0), `helpers.ts` (provenance of a slice and of a list of
       recent runs).
    4. `client/src/components/StatCard/StatCard.tsx`: optional `badge` slot beside the value and `deltaUnavailable`
       text (muted "—" with the reason on hover and for screen readers, "Not enough history to compare", E12).
    5. `client/src/vendor/ui/charts/Donut.tsx`: optional `center?: React.ReactNode` rendered in the ring (additive);
       new `Donut.test.tsx`.
    6. `client/src/app/agents/_components/AgentCard/AgentCardStats.tsx`: the new `AcceptRate` display, still 30 days
       (DC-6, E21); update `AgentCard.test.tsx`.
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, react-testing-library, typescript-expert
  - **Owned paths:** `client/src/lib/agentStats.ts`, `client/src/lib/agentStats.test.ts`,
    `client/src/components/AcceptRate/**`, `client/src/components/CostProvenance/**`, `client/src/components/StatCard/**`,
    `client/src/vendor/ui/charts/Donut.tsx`, `client/src/vendor/ui/charts/Donut.test.tsx`,
    `client/src/app/agents/_components/AgentCard/AgentCardStats.tsx`,
    `client/src/app/agents/_components/AgentCard/AgentCard.test.tsx`
  - **Depends-on:** T1, T2
  - **Risk:** medium
  - **Known gotchas:**
    - Assert token colours with `toHaveStyle({ color: "var(--ok)" })`; jsdom keeps CSS variables (`client/INSIGHTS.md`
      2026-12-20, `AcceptRate.test.tsx:11`).
    - `--success`/`--danger`/`--warning`/`--text-tertiary` are undefined tokens; use `--ok`/`--warn`/`--crit` and
      `--text-muted`/`--text-secondary` (`client/INSIGHTS.md` 2026-12-14).
    - Biome: `onMouseEnter/Leave` and `onFocus` on a plain `div` are flagged; put hover/focus behaviour on the info
      `<button>` (`client/INSIGHTS.md` 2026-11-29).
    - "small sample" must be text, not colour only (NFR Accessibility).
    - Expected red window: removing the period helpers and the old AcceptRate parts breaks files under
      `src/app/agent-performance/` and `src/app/agents/[id]/` until T7/T8 — do not touch them.
  - **Acceptance:**
    - `cd client && pnpm exec vitest run src/lib/agentStats.test.ts src/components/AcceptRate src/components/CostProvenance src/components/StatCard src/vendor/ui/charts src/app/agents/_components/AgentCard --maxWorkers=2 --minWorkers=1`
      green with no `IntlError`, incl.:
      `AcceptRate.test.tsx` › "shows <x>% (<accepted>/<decided>), green at ≥ 60 % and amber below, — at 0 decided,
      small sample at 4 decided and none at 5";
      `CostProvenance.test.tsx` › "billed when all cost was reported", "estimated with the billed / estimated split when
      mixed", "counts source not recorded as estimated", "explains billed vs estimated on hover and on keyboard focus",
      "shows <n> runs without cost and — when no run has a known cost";
      `StatCard.test.tsx` › "shows the provenance badge and Not enough history to compare";
      `Donut.test.tsx` › "renders the centre total";
      `AgentCard.test.tsx` › "the card line uses the shared accept-rate display over 30 days".
    - `cd client && pnpm typecheck 2>&1 | grep 'error TS' | grep -E '^src/(lib/agentStats|components/(AcceptRate|CostProvenance|StatCard)|vendor/ui/charts|app/agents/_components/AgentCard)'`
      prints nothing (own paths; T5 runs at the same time); `pnpm exec biome lint src/lib/agentStats.ts src/components/AcceptRate src/components/CostProvenance src/components/StatCard src/vendor/ui/charts src/app/agents/_components/AgentCard`
      clean.

### Phase 3 — Screens and server integration   (runs: parallel: T7 ∥ T8 ∥ T9)
- **T7 — Client Agent Performance view**
  - **Satisfies:** APD-AC7, APD-AC8, APD-AC9, APD-AC10, APD-AC11, APD-AC13, APD-AC14, APD-AC15, APD-AC16, APD-AC17,
    APD-AC21, APD-AC22, APD-AC23, APD-AC24, APD-AC25, APD-AC26, APD-AC28, APD-AC29 (dashboard side; also APD-AC2,
    APD-AC3 on this screen)
  - **Action:**
    1. `AgentPerformanceView.tsx`: window from `useStatsWindowParam()`; `AppShell onRefresh={refetch}`; header (title,
       subtitle unchanged, DC-6) + `StatsToolbar`; states in this order: `isPending` or (`isError` while fetching, i.e.
       Retry) → skeleton cards/table/donuts with `role="status"` and no number; `isError` → `ErrorState` with the reason
       and Retry; `agent_count === 0` → "No agents yet" with a link to `/agents`; `runs_total === 0` →
       `StatsEmptyWindow` (its "Custom range" action opens the picker on the custom form); else the dashboard.
    2. `PerformanceSummary.tsx`: TOTAL RUNS + `runs_series` sparkline (text equivalent); TOTAL COST with
       `CostProvenance` (full), the change against `cost_total_prev_usd` or `deltaUnavailable`, `RunsWithoutCost`;
       AVG ACCEPT RATE from `totals` (ring, `AcceptRate`, `AcceptRateBasedOn`); MOST-ACTIVE AGENT tile, name,
       "<n> runs · <accept rate>".
    3. `AgentPerfTable.tsx` / `AgentPerfRow.tsx`: semantic `<table>`; column headers are buttons inside `<th
       aria-sort>`; sort state `sort`/`dir` in the URL (default accept rate descending, E14); `helpers.ts`
       `sortRows(rows, sort, dir)` with the APD-AC13 tiers and E14 ties, unknown values after known, agents without runs
       last in both directions; rows without runs read "No runs in this period" and "—" in every figure column; Avg cost
       with compact `CostProvenance`; accept rate via `AcceptRate` + `TrendArrow` (hidden per E13 using `small_sample`,
       `decided_prev`); Last run relative time with the full date in `title`; "View" →
       `/agents/<id>?tab=stats&<windowSearchParams>`; row toggle by click or Enter shows last 5 runs (duration
       sparkline, "last 5 runs · avg <s>s · <cost>" + provenance from `recent[].cost_source`) and local/CI counts with
       no request; note "Includes <n> runs of deleted agents" when `deleted_agent_runs > 0`.
    4. `CostBreakdown.tsx`: "By agent" slices by `agent_id` (own colour; `null` → "Deleted agent"), "By model"
       ("Unknown model"), `Donut center` = `formatUsd(cost.total_usd)` (equals the TOTAL COST card), legend "est." for a
       slice with estimated cost, `CostProvenance` beside the title, `RunsWithoutCost`, "No cost recorded in this
       period" when `cost.total_usd` is null.
    5. Delete `PeriodPicker.tsx`; keep `ComparabilityCaveat` (DC-6); update `helpers.test.ts` and
       `AgentPerformanceView.test.tsx` (AppShell mock renders a Refresh button wired to `onRefresh`; a fetch spy records
       method + path).
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/agent-performance/**`
  - **Depends-on:** T5, T6
  - **Risk:** medium
  - **Known gotchas:**
    - TanStack v5: after an error, a Retry keeps `status: 'error'` with `fetchStatus: 'fetching'` (`isLoading` stays
      false) — show skeletons for `isError && isFetching` (APD-AC23 includes Retry).
    - `next/link` renders a plain `<a>` in vitest; assert `href` instead of clicking (jsdom "navigation not
      implemented"); keyboard tests on real timers (`client/INSIGHTS.md` 2026-11-29).
    - `createTestQueryClient` has retries off; the app's 60 s stale time means a window switched back to shows cached
      data at once (correct window, no skeleton).
    - Load messages from the real `messages/en` files via `renderWithProviders`, never hand-written partial messages
      (`client/INSIGHTS.md` 2026-12-20).
    - Server labels "Deleted agent"/"Unknown model" are still sent; slices are now matched by `agent_id === null`, not
      by label (`constants.ts:3-4`).
    - The messages file is read-only for this task; report a missing key instead of editing it.
  - **Acceptance:**
    - `cd client && pnpm exec vitest run src/app/agent-performance --maxWorkers=2 --minWorkers=1` green with no
      `IntlError`, incl. `AgentPerformanceView.test.tsx` ›
      "shows TOTAL RUNS with its sparkline, TOTAL COST with provenance and its change, AVG ACCEPT RATE based on N studio
      findings and MOST-ACTIVE AGENT" (APD-AC7, APD-AC8),
      "shows Not enough history to compare when the previous period has no known cost",
      "each donut centre equals the TOTAL COST card; slices per agent id, Deleted agent, Unknown model; No cost recorded
      in this period" (APD-AC9, APD-AC10),
      "lists every agent with tile, name, disabled badge, runs, avg cost, avg duration, accept rate with denominator and
      trend arrow, last run with full date on hover and View" (APD-AC11),
      "an agent without runs reads No runs in this period with — in every figure column, never $0.00 or 0%" (APD-AC14),
      "header activation by mouse and keyboard sorts, reverses, sets aria-sort and keeps sort/dir in the URL; default
      accept rate descending" (APD-AC15),
      "click or Enter toggles the last-5-runs line with provenance and local/CI counts without a request" (APD-AC16),
      "View carries days or from/to" (APD-AC17),
      "billed, mixed, estimated and source-not-recorded provenance on the cards, column and breakdown; runs without
      cost" (APD-AC21, APD-AC22),
      "pending request shows skeletons and no figure, also after a window change and during Retry" (APD-AC23),
      "a failed request shows the reason and Retry with the picker and Sync CI usable; Retry sends one GET" (APD-AC24),
      "agents without runs in the window show the empty state naming the window with Show 90 days or Custom range and no
      card, table or breakdown" (APD-AC25),
      "no agents shows No agents yet with a link to create one" (APD-AC26),
      "load, window change, Retry and top-bar Refresh send only GETs; sort and expand send none" (APD-AC28),
      "Sync CI sends one POST then one GET for the current window and keeps figures on failure" (APD-AC29),
      "renders the shared window picker and applies a custom range to the URL and the request" (APD-AC2, APD-AC3);
      `helpers.test.ts` › "accept-rate sort: ≥ 5 decided, then small sample, then none decided, then no runs, in both
      directions, ties by decided, runs, name" (APD-AC13), "every column sorts unknown after known and no-run agents
      last" (APD-AC15).
    - `cd client && pnpm typecheck 2>&1 | grep 'error TS' | grep '^src/app/agent-performance/'` prints nothing;
      `pnpm exec biome lint src/app/agent-performance` clean.

- **T8 — Client Stats tab on the shared window**
  - **Satisfies:** APD-AC14, APD-AC19, APD-AC21, APD-AC22, APD-AC23, APD-AC24, APD-AC28, APD-AC29 (Stats tab side; also
    APD-AC2, APD-AC3, APD-AC6, APD-AC17 receiving side)
  - **Action:**
    1. `StatsTab.tsx`: window from `useStatsWindowParam()`; `StatsToolbar` above the content (caption with
       `data_since`, Sync CI, picker); states as in T7 (skeletons incl. Retry, `ErrorState`, `runs === 0` →
       `StatsEmptyWindow`); keep `RunTraceSlot`.
    2. `StatsSummary.tsx`: TOTAL RUNS + local/CI split + `runs_series` sparkline; AVG COST / RUN with
       `CostProvenance` (full), change vs `avg_cost_prev_usd` or "Not enough history to compare", `RunsWithoutCost`;
       AVG DURATION; ACCEPT RATE with `AcceptRate` + `AcceptRateBasedOn`.
    3. `UsageList.tsx` and its two cards: share captions; "No memory pulled in this period".
    4. Replace `SeverityWeeklyBars.tsx` with `SeverityBucketBars.tsx`: six bars from `findings_by_bucket`, labels
       h/d/w + index by `window.series_unit`, "<n> findings in period", hover/`title` and figcaption naming each part's
       range and counts, "in progress" on the part containing now, empty "upcoming" parts.
    5. Findings by category: `Donut center` = total count, legend "count · %", "small sample" under 5 findings (E20).
    6. `RunHistoryTable.tsx`: the window's ≤ 20 runs with `RunCostSource` in the Cost column.
    7. `client/src/app/agents/[id]/page.tsx`: `AppShell onRefresh={tab === "stats" ? refetchStats : undefined}` with
       `useRefetchAgentStats()`; `setTab` keeps the window params (it already copies the search).
    8. Update `helpers.ts`, `helpers.test.ts`, `styles.ts`, `StatsTab.test.tsx`.
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/**`,
    `client/src/app/agents/[id]/page.tsx`
  - **Depends-on:** T5, T6
  - **Risk:** medium
  - **Known gotchas:**
    - `RunTraceSlot` calls `useRouter` only in its open child; tests that never open a trace need no navigation mock,
      but `useStatsWindowParam` does — mock `next/navigation` (`client/INSIGHTS.md` 2026-12-20 RunTraceSlot entry).
    - The Retry skeleton rule from T7 applies (`isError && isFetching`).
    - The agent page's left column renders agent cards (30-day GET); the request-count assertions run on `StatsTab`
      alone (Feasibility, NFR Requests).
    - The messages file is read-only for this task; report a missing key instead of editing it.
  - **Acceptance:**
    - `cd client && pnpm exec vitest run "src/app/agents/[id]/_components/AgentEditor/_components/StatsTab" --maxWorkers=2 --minWorkers=1`
      green with no `IntlError`, incl. `StatsTab.test.tsx` ›
      "computes every card and section for the window: local/CI split and sparkline, avg cost with provenance and its
      change or Not enough history to compare, avg duration, accept rate based on N studio findings, skill and memory
      share captions, six parts with in progress and n findings in period, category donut with centre total and small
      sample, the window's 20 newest runs" (APD-AC19),
      "an agent without runs in the window shows the empty state naming the window with a longer-range action"
      (APD-AC14), "run history marks billed, est. and source not recorded per run" (APD-AC21), "runs without cost are
      counted, never $0.00" (APD-AC22), "pending and Retry show skeletons with no figure" (APD-AC23), "a failed request
      shows the error with Retry, picker and Sync CI usable" (APD-AC24), "load, window change, Retry and Refresh send
      only GETs" (APD-AC28), "Sync CI sends one POST then one GET for the current window" (APD-AC29), "reads the window
      from the URL it was opened with and renders the shared picker and caption" (APD-AC2, APD-AC6, APD-AC17).
    - `cd client && pnpm typecheck 2>&1 | grep 'error TS' | grep -E '^src/app/agents/\[id\]/'` prints nothing;
      `pnpm exec biome lint "src/app/agents/[id]"` clean.

- **T9 — Server integration tests: windows, sums, provenance, no outbound calls, write path**
  - **Satisfies:** APD-AC5, APD-AC8, APD-AC9, APD-AC12, APD-AC19, APD-AC20, APD-AC21, APD-AC22, APD-AC27 (integration
    verification hints)
  - **Action:**
    1. `server/test/agent-stats.it.test.ts`: move to the new service signature (`parseStatsWindow({ days: '30' }, NOW)`)
       and new semantics (six window parts instead of weekly bars, history and last run inside the window, R5); add:
       SQL `sum(cost_usd)` of counted runs = `cost.total_usd` = Σ `cost_by_agent.usd` = Σ `cost_by_model.usd` (1e-9),
       `runs_total = Σ rows.runs + deleted_agent_runs`; most-active ties and a deleted agent with more runs; slices per
       agent id for two same-name agents; `small_sample` false at 5 decided, true at 4; a past custom range leaves out
       later runs, findings, skills and memory; `CostSummary` invariants with provider, estimate and null-source runs;
       `runs_without_cost`.
    2. `server/test/agent-stats-routes.it.test.ts` (new, `buildApp({ config, db, overrides })`): both endpoints echo the
       same window (frozen `Date`); 400 `invalid_window` for `days=14`, `days`+`from`, `from` without `to`, To < From,
       To > today, 367 days; LLM (`openai`/`anthropic`/`openrouter`), GitHub, git, web-fetch and embedder doubles that
       throw on any call plus a `fetch` stub that throws, then 200 for days 1/7/30/90 and a custom range on both
       endpoints; another workspace's agent → 404.
    3. `server/test/cost-source.it.test.ts` (new): a local review run with `MockLLMProvider` (`costSource: 'estimate'`,
       then `'provider'`) stores `agent_runs.cost_source`; CI ingest of an artifact with `cost_source: 'provider'` stores
       it, without the field stores null, with `cost_usd: null` stores null.
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** unit-testing, drizzle-orm-patterns, fastify-best-practices, onion-architecture (R11)
  - **Owned paths:** `server/test/agent-stats.it.test.ts`, `server/test/agent-stats-routes.it.test.ts`,
    `server/test/cost-source.it.test.ts`
  - **Depends-on:** T1, T4
  - **Risk:** medium
  - **Known gotchas:**
    - A file importing `test/helpers/pg.ts` must end in `.it.test.ts`; suites self-skip without Docker — confirm the
      run reports 0 skipped (`server/CLAUDE.md`, `TESTING.md`).
    - `vi.waitFor` advances fake timers; wait for background review runs with `waitForPrRuns`
      (`server/test/helpers/runs.ts:14`) or a counted loop, and freeze only `Date` (`server/INSIGHTS.md` 2026-12-20).
    - Raw SQL in assertions: pass dates as ISO text with `::timestamptz` (`server/INSIGHTS.md` 2026-12-20).
    - `MockGitHubClient` methods are typed by inference; override with `Object.assign(new MockGitHubClient(), { … })`
      (`server/INSIGHTS.md` 2026-12-20).
    - Agents created in one transaction share `now()`; set `createdAt` when order matters (`server/INSIGHTS.md`
      2026-12-20).
    - `reportDependentObjects` NOTICEs during migration are harmless (`server/INSIGHTS.md` 2026-12-13); run these files
      with `--maxWorkers=2` and re-run a timeout once in isolation before debugging (root `INSIGHTS.md` 2026-12-20).
  - **Acceptance:** `cd server && pnpm exec vitest run test/agent-stats.it.test.ts test/agent-stats-routes.it.test.ts test/cost-source.it.test.ts --maxWorkers=2 --minWorkers=1`
    green with Docker running, 0 skipped, incl.:
    `agent-stats.it.test.ts` › "TOTAL COST equals the SQL sum of known costs and both breakdowns within 1e-9; runs_total
    = Σ rows + deleted_agent_runs" (APD-AC9), "names the existing agent with most runs, ties A–Z, never a deleted agent"
    (APD-AC8), "small_sample is false at 5 decided and true at 4" (APD-AC12), "a past custom range leaves out later runs,
    findings, skills and memory" (APD-AC19), "CostSummary invariants hold for provider, estimate and source-not-recorded
    runs" (APD-AC21), "runs without cost are counted in runs_without_cost and left out of totals" (APD-AC22);
    `agent-stats-routes.it.test.ts` › "both endpoints echo the same resolved window", "400 invalid_window for days=14,
    days with from, from without to, To < From, To > today and 367 days" (APD-AC5), "answers 200 for every preset and a
    custom range while every outbound double throws" (APD-AC27), "another workspace's agent is 404" (NFR Security);
    `cost-source.it.test.ts` › "a local run and a CI ingest store the cost source; an artifact without the field stores
    none" (APD-AC20).

### Phase 4 — Parity and security   (runs: parallel: T10 ∥ T11; T10 may start as soon as T4 is done and a slot is free)
- **T10 — APD-AC18 parity test: dashboard row equals the Stats tab**
  - **Satisfies:** APD-AC18
  - **Action:** New `server/test/agent-stats-parity.it.test.ts`: real Postgres, `buildApp`, frozen `Date`; a fixture
    with ≥ 4 agents (one disabled, two with the same name, one without runs), a deleted agent's runs, local and CI runs
    spread over 200 days with provider / estimate / no source / null cost and null durations, studio findings accepted /
    dismissed / undecided and CI findings. For every agent × {days 1, 7, 30, 90, a past custom range, a custom range
    ending today}: `GET /agent-performance` row vs `GET /agents/:id/stats` must match field by field — `runs`,
    `runs_local`, `runs_ci`, `cost` (deep equal), `avg_cost_usd`, `avg_duration_ms` = `avg_latency_ms`, `accepted`,
    `dismissed`, `pending`, `accept_rate`, `small_sample`, `last_run_at`, `accept_rate_prev`, `cost_usd_prev` =
    `avg_cost_prev_usd`, `task_count`, and both `window` echoes. Assert the number of comparisons (agents × 6).
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** unit-testing, fastify-best-practices
  - **Owned paths:** `server/test/agent-stats-parity.it.test.ts`
  - **Depends-on:** T1, T4
  - **Risk:** low
  - **Known gotchas:** freeze only `Date` so both requests share one "now" (else windows ending now differ by ms);
    set `createdAt` explicitly for agents; no `vi.waitFor` (`server/INSIGHTS.md` 2026-12-14, 2026-12-20).
  - **Acceptance:** `cd server && pnpm exec vitest run test/agent-stats-parity.it.test.ts --maxWorkers=2 --minWorkers=1`
    green, 0 skipped: `agent-stats-parity.it.test.ts` › "for every agent and window the /agent-performance row equals
    /agents/:id/stats field by field" with the asserted comparison count.

- **T11 — Security review of the untrusted inputs**
  - **Satisfies:** support (NFR Security for APD-AC5's window parameters and APD-AC20's artifact field)
  - **Action:** Run the `security-reviewer` agent (read-only) on: `server/src/modules/agent-stats/routes.ts`,
    `domain/window.ts`, `repository.ts` (bound parameters, workspace scoping of every query incl. `earliestRunAt`, raw
    SQL bounds), `server/src/vendor/shared/contracts/eval-ci.ts` + `server/src/modules/ci/domain/ingest-record.ts` +
    `agent-runner/src/artifact.ts` (enum-only `cost_source`, no secret in the artifact), `client/src/lib/statsWindow.ts`
    and `client/src/components/StatsWindowPicker/**` (URL parsing, no injection into hrefs), the two screens (agent
    names, model ids and labels rendered as text, no `dangerouslySetInnerHTML`, `title` attributes only with plain
    text), and the route log line (no names, costs or secrets). Specific checks: anchored fixed-length date regex
    (no ReDoS), huge or repeated parameters, `days=1e3`, prototype keys in the query, cross-workspace agent ids. Each
    HIGH/CRITICAL finding is fixed by an `implementer` in the owning task's paths with a regression test, then
    re-reviewed.
  - **Module:** server · client · agent-runner (review only)
  - **Type:** backend (review)
  - **Skills to use:** security, onion-architecture (review rules R4/R6)
  - **Owned paths:** none (read-only); fixes take the owned paths of the task that wrote the file, after T7–T10 finish
  - **Depends-on:** T7, T8, T9
  - **Risk:** low
  - **Known gotchas:** regexes over attacker-controlled text must not start with unbounded classes; probe with
    10K/20K/40K inputs (`server/INSIGHTS.md` 2026-12-20 regex entry). A same-repository author forging
    `cost_source: provider` is an accepted risk (spec Edge cases) — not a finding.
  - **Acceptance:** the reviewer's report lists every finding with severity and confidence; zero open HIGH/CRITICAL; each
    fix has a named regression test that passes in its package suite.

### Phase 5 — Verification and screenshots   (runs: sequential: T12)
- **T12 — Full verification, budgets, regressions and screenshots**
  - **Satisfies:** support (DC-3, DC-4, DC-5, DC-6, DC-7, DC-9; UI checks of every AC; NFR latency/payload)
  - **Action:**
    1. DC-4 suites, all green: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' --maxWorkers=2 --minWorkers=1 && pnpm arch:check`
       and `pnpm exec vitest run .it.test --maxWorkers=2 --minWorkers=1`; `cd client && pnpm typecheck && pnpm lint &&
       pnpm exec vitest run --maxWorkers=2 --minWorkers=1 2>&1 | tee <scratchpad>/client-test.log` with `grep -c IntlError`
       = 0; `cd reviewer-core && npm run typecheck && npx vitest run --maxWorkers=2 --minWorkers=1`; `cd agent-runner &&
       pnpm typecheck && pnpm exec vitest run --maxWorkers=2 --minWorkers=1 && pnpm build`; `diff -r
       server/src/vendor/shared client/src/vendor/shared` empty.
    2. Messages cleanup: remove keys of `agentPerformance.json` no longer referenced (grep each key under `client/src`),
       re-run the duplicate-key check, the ICU parse check from T2 and the client tests.
    3. DC-3: review the 0019 SQL (one nullable column) and that files 0000–0018 are unchanged.
    4. Scratch stack (never the shared DB): `CREATE DATABASE devdigest_apd` in the dev container, server from this
       tree with `DATABASE_URL=…/devdigest_apd API_PORT=3101` → `pnpm db:migrate && pnpm db:seed`, fixture rows from a
       throwaway script in the session scratchpad (agents incl. same-name, disabled, without runs, deleted; runs with
       provider / estimate / no source / null cost over 400 days; findings decided 0/4/5+); client with
       `NEXT_PUBLIC_API_BASE=http://localhost:3101 pnpm exec next dev -p 3100`.
    5. NFR budgets on the scratch DB with ~20,000 runs: `curl -w '%{time_total}'` × 20 per endpoint (p95 ≤ 800 ms /
       ≤ 500 ms, 366-day window included), response size ≤ 64 KB for 20 agents, one log line per request without names
       or costs. A miss is reported to the owner with the contingency from Feasibility (no index without the owner).
    6. DC-5/DC-6 regression by eye and in the browser: sidebar, crumb, search, theme toggle, notifications, avatar,
       agent editor header and tabs, agents list cards fixed at 30 days with the new accept-rate format, title/subtitle,
       comparability caveat, disabled badge, Skill Stats tab unchanged.
    7. DC-7 screenshots with headless-Chrome CDP into `specs/assets/agent-performance-dashboard/screens/`:
       `dashboard-30-days.png`, `dashboard-1-day.png`, `dashboard-custom-range.png`, `dashboard-picker-custom.png`,
       `dashboard-small-sample.png`, `dashboard-cost-billed.png`, `dashboard-cost-mixed.png`,
       `dashboard-cost-estimated-unrecorded.png`, `dashboard-runs-without-cost.png`, `dashboard-agent-without-runs.png`,
       `dashboard-row-expanded.png`, `dashboard-no-runs-in-window.png`, `dashboard-no-agents.png`,
       `dashboard-loading.png`, `dashboard-error.png`, `stats-30-days.png`, `stats-1-day.png`,
       `stats-custom-range.png`, `stats-run-history-provenance.png`, `stats-no-runs-in-window.png`, `stats-loading.png`,
       `stats-error.png`; compare each against the design image and the reference frames (inventory I1–I51).
    8. DC-9: grep the whole diff (tracked changes and new files) for the owner's DC-9 word list, supplied by the main
       session; zero hits.
    9. Browser network panel check (APD-AC28): reload, window change, Retry, top-bar Refresh, sort, expand → only GETs;
       Sync CI → one POST + GETs.
    10. Stop every process started here; kill vitest workers whose parent is 1.
  - **Module:** server · client · reviewer-core · agent-runner
  - **Type:** e2e (manual verification)
  - **Skills to use:** next-best-practices (dev server), security (log check), engineering-insights (end of task)
  - **Owned paths:** `specs/assets/agent-performance-dashboard/screens/*.png`, `client/messages/en/agentPerformance.json`
    (cleanup only)
  - **Depends-on:** T1–T11
  - **Risk:** medium
  - **Known gotchas:**
    - Use a separate database in the same container and a worktree server/client on other ports (root `INSIGHTS.md`
      2026-11-30); never `docker compose down -v`.
    - Screenshots: headless Chrome with `--remote-debugging-port`, request each page once with curl first (the first
      shot during compilation is blank), hover/open the picker via `Runtime.evaluate` before `Page.captureScreenshot`,
      `Page.reload` after changing localStorage (`client/INSIGHTS.md` 2026-11-22, 2026-12-20; root `INSIGHTS.md`
      2026-12-13, 2026-12-27). Loading: CDP `Network.emulateNetworkConditions` or a delayed `node:http` mock; error:
      stop the API.
    - After `vendor/shared` edits with `next dev` running, `touch client/next.config.mjs` instead of killing the client
      (`client/INSIGHTS.md` 2026-12-06). Do not `next build` in `client/` while `next dev` runs (`client/INSIGHTS.md`
      2026-11-29).
    - Live checks only after `git status` shows every wave's server files settled; `tsx watch` restarts mid-request
      (root `INSIGHTS.md` 2026-12-06).
  - **Acceptance:** every command in step 1 exits 0; the latency/payload numbers are recorded in the task report and
    within budget (or escalated); the 22 PNGs exist under `specs/assets/agent-performance-dashboard/screens/`; the
    DC-9 grep and the IntlError grep print 0; `git status --short` lists only paths owned by T1–T12.

## AC coverage
| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| APD-AC1 | P1 | unit test · UI check | T5, T12 | `client/src/vendor/ui/shell/Sidebar.test.tsx` › "Agent Performance is listed in GLOBAL and active on /agent-performance with and without window parameters"; T12 browser check |
| APD-AC2 | P1 | unit test · UI check | T5, T7, T8, T12 | `StatsWindowPicker.test.tsx` › "offers 1, 7, 30, 90 days and Custom range …"; `AgentPerformanceView.test.tsx` › "renders the shared window picker …"; `StatsTab.test.tsx` › "… renders the shared picker and caption"; screenshot `dashboard-picker-custom.png` |
| APD-AC3 | P2 | unit test · UI check | T5, T7, T12 | `statsWindow.test.ts` › "round-trips presets and custom ranges through URL params …"; `useStatsWindowParam.test.tsx` › "writes days or from/to …"; T12 reload of a custom range |
| APD-AC4 | P2 | unit test · UI check | T5, T12 | `statsWindow.test.ts` › "rejects an unparseable date, To before From, To after today (UTC) and more than 366 days", "an invalid URL window falls back to 30 days"; `StatsWindowPicker.test.tsx` › "names the broken rule … disables Apply" |
| APD-AC5 | P1 | unit test · integration test | T4, T9 | `server/test/agent-stats-window.test.ts` › window rules + "rejects days=14 …"; `agent-stats-route.test.ts` › "both routes answer 400 invalid_window …"; `agent-stats-routes.it.test.ts` › "both endpoints echo the same resolved window", "400 invalid_window for …" |
| APD-AC6 | P2 | unit test · UI check | T4, T5, T8, T12 | `statsWindow.test.ts` › "captions for a preset, 1 day, a past custom range and a custom range ending today"; `StatsWindowCaption.test.tsx` › "adds No data before <date> …"; `agent-stats-service.test.ts` (data_since) |
| APD-AC7 | P1 | unit test · UI check | T4, T6, T7, T12 | `AgentPerformanceView.test.tsx` › "shows TOTAL RUNS with its sparkline, TOTAL COST … MOST-ACTIVE AGENT", "shows Not enough history to compare …"; screenshot vs design image |
| APD-AC8 | P1 | unit test · integration test | T4, T7, T9 | `agent-stats-domain.test.ts` › "most-active agent: most runs, ties A–Z …"; `agent-stats.it.test.ts` › "names the existing agent with most runs …" |
| APD-AC9 | P1 | integration test · UI check | T4, T7, T9, T12 | `agent-stats.it.test.ts` › "TOTAL COST equals the SQL sum … within 1e-9; runs_total = Σ rows + deleted_agent_runs"; `AgentPerformanceView.test.tsx` › "each donut centre equals the TOTAL COST card …" |
| APD-AC10 | P2 | unit test · UI check | T4, T7, T12 | `agent-stats-cost.test.ts` › "by-agent slices keyed by agent id …"; `AgentPerformanceView.test.tsx` › "… slices per agent id, Deleted agent, Unknown model; No cost recorded in this period" |
| APD-AC11 | P1 | unit test · UI check | T7, T12 | `AgentPerformanceView.test.tsx` › "lists every agent with tile, name, disabled badge, runs, avg cost, avg duration, accept rate with denominator and trend arrow, last run … and View" |
| APD-AC12 | P1 | unit test · integration test | T4, T6, T9 | `AcceptRate.test.tsx` › "shows <x>% (<accepted>/<decided>) … small sample at 4 decided and none at 5"; `agent-stats-domain.test.ts` › "small_sample is false at 5 decided and true at 4"; `agent-stats.it.test.ts` › same |
| APD-AC13 | P1 | unit test | T7 | `client/src/app/agent-performance/_components/AgentPerformanceView/helpers.test.ts` › "accept-rate sort: ≥ 5 decided, then small sample, then none decided, then no runs, in both directions …" |
| APD-AC14 | P1 | unit test · UI check | T5, T7, T8, T12 | `AgentPerformanceView.test.tsx` › "an agent without runs reads No runs in this period …"; `StatsTab.test.tsx` › "an agent without runs in the window shows the empty state …"; `StatsEmptyWindow.test.tsx` |
| APD-AC15 | P2 | unit test · UI check | T7, T12 | `helpers.test.ts` › "every column sorts unknown after known …"; `AgentPerformanceView.test.tsx` › "header activation by mouse and keyboard sorts …" |
| APD-AC16 | P2 | unit test · UI check | T7, T12 | `AgentPerformanceView.test.tsx` › "click or Enter toggles the last-5-runs line … without a request" |
| APD-AC17 | P2 | unit test · UI check | T7, T8 | `AgentPerformanceView.test.tsx` › "View carries days or from/to"; `StatsTab.test.tsx` › "reads the window from the URL it was opened with …" |
| APD-AC18 | P1 | integration test · UI check | T4, T10, T12 | `server/test/agent-stats-parity.it.test.ts` › "for every agent and window the /agent-performance row equals /agents/:id/stats field by field"; `agent-stats-service.test.ts` › "stats and the agent's performance row come from one aggregation …"; T12 one agent, one window, both screens |
| APD-AC19 | P2 | integration test · unit test · UI check | T4, T8, T9, T12 | `agent-stats.it.test.ts` › "a past custom range leaves out later runs, findings, skills and memory"; `agent-stats-window.test.ts` › "six equal severity parts …"; `StatsTab.test.tsx` › "computes every card and section for the window …" |
| APD-AC20 | P1 | unit test · integration test | T1, T9 | `reviewer-core/test/cost.test.ts` (4 cases), `reviewer-core/test/openrouter.test.ts`, `reviewer-core/test/run.test.ts` › "run cost source …", `server/test/adapters.test.ts` › "Anthropic and OpenAI adapters mark price-book cost as estimate …", `agent-runner/src/artifact.test.ts` › "writes cost_source …", `server/test/ci-domain.test.ts` › "buildIngestRecord keeps the artifact's cost_source …"; `server/test/cost-source.it.test.ts` › "a local run and a CI ingest store the cost source; an artifact without the field stores none" |
| APD-AC21 | P1 | unit test · integration test · UI check | T4, T6, T7, T8, T9, T12 | `agent-stats-cost.test.ts` › "CostSummary all-billed, mixed, all-estimated and source-not-recorded …"; `CostProvenance.test.tsx` (5 cases); `AgentPerformanceView.test.tsx` › "billed, mixed, estimated and source-not-recorded provenance …"; `StatsTab.test.tsx` › "run history marks billed, est. and source not recorded per run"; `agent-stats.it.test.ts` › "CostSummary invariants hold …" |
| APD-AC22 | P2 | unit test · integration test | T4, T6, T7, T8, T9 | `agent-stats-cost.test.ts` › "runs without cost are counted, never $0"; `CostProvenance.test.tsx` › "shows <n> runs without cost and — …"; `agent-stats.it.test.ts` › "runs without cost are counted in runs_without_cost …" |
| APD-AC23 | P1 | unit test · UI check | T7, T8, T12 | `AgentPerformanceView.test.tsx` › "pending request shows skeletons and no figure, also after a window change and during Retry"; `StatsTab.test.tsx` › "pending and Retry show skeletons with no figure"; screenshots `*-loading.png` |
| APD-AC24 | P1 | unit test · UI check | T7, T8, T12 | `AgentPerformanceView.test.tsx` › "a failed request shows the reason and Retry … Retry sends one GET"; `StatsTab.test.tsx` › "a failed request shows the error with Retry …"; screenshots `*-error.png` |
| APD-AC25 | P1 | unit test · UI check | T5, T7, T12 | `AgentPerformanceView.test.tsx` › "agents without runs in the window show the empty state naming the window …"; `StatsEmptyWindow.test.tsx` › "names the window and offers Show 90 days, or Custom range …" |
| APD-AC26 | P2 | unit test · UI check | T7, T12 | `AgentPerformanceView.test.tsx` › "no agents shows No agents yet with a link to create one"; screenshot `dashboard-no-agents.png` |
| APD-AC27 | P1 | integration test | T4, T9 | `server/test/agent-stats-routes.it.test.ts` › "answers 200 for every preset and a custom range while every outbound double throws" |
| APD-AC28 | P1 | unit test · UI check | T5, T7, T8, T12 | `AgentPerformanceView.test.tsx` › "load, window change, Retry and top-bar Refresh send only GETs; sort and expand send none"; `StatsTab.test.tsx` › "load, window change, Retry and Refresh send only GETs"; T12 browser network panel |
| APD-AC29 | P2 | unit test · UI check | T5, T7, T8, T12 | `SyncCiButton.test.tsx` › "sends one POST while busy …"; `AgentPerformanceView.test.tsx` › "Sync CI sends one POST then one GET …"; `StatsTab.test.tsx` › "Sync CI sends one POST then one GET for the current window" |

Uncovered ACs: none.

## Execution brief (multi-agent only)
Every parallel implementer prompt must include:
- its task block verbatim and the Owned paths of every task running at the same time (hands off): Phase 1 T1/T2/T3,
  Phase 2 T4/T5/T6, Phase 3 T7/T8/T9, Phase 4 T10 (+ fixes from T11 only after T7–T10 finish);
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`; `biome --write` / formatters on wide globs
  (format only owned files); lockfile edits; `pnpm db:migrate` on the shared dev DB; `docker compose down -v`. See root
  `INSIGHTS.md`, 2026-12-06: two parallel implementers ran `git stash` in the shared checkout and hid each other's edits;
- **expected red window:** contracts are final from T1, so `tsc` errors in files owned by another task are expected
  until that task finishes (server `src/modules/agent-stats/**` until T4; client `src/app/agent-performance/**` and
  `src/app/agents/**` until T6–T8). Never fix them; check `tsc` filtered to your own paths as your Acceptance says;
- `client/messages/en/agentPerformance.json` is owned by T2 (Phase 1) and T12 (cleanup) only; T5–T8 read it and report
  any missing key (name + English text) in their final message instead of editing it;
- every vitest run uses `--maxWorkers=2 --minWorkers=1` (all packages are on Vitest 2); headless sessions run with
  `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0`, and orphaned vitest workers (parent 1) are killed afterwards (root
  `INSIGHTS.md` 2026-12-21);
- no live API calls or dev-server checks while server files are being edited; those happen in T12 (root `INSIGHTS.md`
  2026-12-06);
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- after each parallel wave the main session checks `git stash list` and `git status` (only owned paths changed), runs
  every package typecheck and confirms that remaining `tsc` errors sit only in paths of tasks not yet done (after
  Phase 2: client `src/app/agent-performance/**` and `src/app/agents/[id]/**`; after Phase 3: none), before the next
  wave and again before handing the tree to the owner, who does all commits, pushes and the pull request.

## Testing strategy
- **reviewer-core (unit):** `cd reviewer-core && npm run typecheck && npx vitest run --maxWorkers=2 --minWorkers=1` —
  `test/cost.test.ts`, `test/openrouter.test.ts` (fake `fetch`), `test/run.test.ts`.
- **server unit (no Docker):** `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' --maxWorkers=2 --minWorkers=1`
  — window, series, cost, figures, service over a fake store, routes (400 without DB), adapters, CI ingest record.
  Plus `pnpm typecheck` and `pnpm arch:check`.
- **server integration (Docker, testcontainers):** `cd server && pnpm exec vitest run .it.test --maxWorkers=2 --minWorkers=1`
  — `agent-stats.it.test.ts`, `agent-stats-routes.it.test.ts`, `cost-source.it.test.ts`, `agent-stats-parity.it.test.ts`.
- **agent-runner:** `cd agent-runner && pnpm typecheck && pnpm exec vitest run --maxWorkers=2 --minWorkers=1 && pnpm build`.
- **client (RTL + jsdom, fetch mocked):** `cd client && pnpm typecheck && pnpm lint && pnpm exec vitest run --maxWorkers=2 --minWorkers=1`
  with stderr free of `IntlError`; per-task subsets in each Acceptance.
- **e2e:** not touched (spec); the browser checks and screenshots in T12 replace a flow.
- **Delivery checks:** DC-2/DC-11 → T3; DC-3 → T1 + T12; DC-4 → every task's Acceptance + T12; DC-5/DC-6/DC-7/DC-9 →
  T12; DC-1, DC-8 (plan-verifier after implementation) and DC-10 (one push, one PR) are owner/process steps outside this
  plan.

## Risks & mitigations
- Contract fan-out leaves `tsc` red across waves → final contract in T1, path-filtered checks per task, full green
  required in T12; the main session runs full typechecks after Phase 3 before T11.
- Hidden semantic drift between the dashboard row and the Stats tab → one `agentFigures()` (T4) + the parity test over
  six windows (T10).
- Floating-point sums break "breakdowns add up" → `total = billed + estimated`, tests at 1e-9, UI centres show
  `cost.total_usd` (never a sum of rounded slices).
- Migration number collides with another branch → delete and regenerate (T1 gotcha); never edit 0000–0018.
- Old runners keep writing no `cost_source` → optional field, "source not recorded" display, README note (T3, DC-11);
  `agent-runner/dist` rebuilt in T1 and T12.
- Latency on 366-day windows → measured in T12; contingency in Feasibility; index only with the owner's consent.
- i18n gaps discovered mid-wave → read-only catalogue, reported keys added between waves.
- Picker focus/positioning bugs invisible to jsdom → CDP screenshots and keyboard pass in T12.
- Sync CI on the Stats tab page refetches the agent cards too → accepted (Feasibility); per-screen request counts tested.

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged
- [x] Every P1 AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it
- [x] Dependencies form a DAG (no cycles)
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths; the execution brief is present
- [x] Every Acceptance is measurable
- [x] Shared-contract changes are an explicit early task that mirrors the client copy
