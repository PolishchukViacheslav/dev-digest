# Implementation Plan: Multi-Agent Review and reviewer memory

| Field | Value |
|---|---|
| Status | Approved (2026-12-20, by the product owner) |
| Spec | `specs/multi-agent-review.md` (Approved 2026-12-20, by the product owner) |
| Execution mode | multi-agent — chosen by the owner (relayed by the main session) on 2026-12-20: `/run-plan docs/plans/multi-agent-review.md --with-tests --max-parallel 3` in worktree `../devdigest-review`, own Claude Code session; ≤ 5 implementer tasks (DC2), ≤ 3 at once |
| Date | 2026-12-20 |

## Overview
A reviewer picks a subset of agents for a PR; the existing review request (`POST /pulls/:id/review`) records one
multi-agent run with linked agent runs, and the existing run executor runs them in parallel, each in its own context,
with live status, a per-agent trace and a grouped "where agents disagree" view on a new `/multi-agent` page. A new
memory module stores team decisions taken through Learn (with provenance and scope), feeds the relevant ones into the
next run's prompt as untrusted data, suppresses learned dismissals after the grounding gate, and offers a dry-run
curator on a new `/memory` page. Everything reuses the existing route, executor, run bus/SSE, trace drawer, live log,
finding card, eval-case editor, tables and contracts; the only schema change is one additive migration.

## Feasibility notes & recommendations
- MAR-AC21: "Stop run" cannot work today. `ReviewService.cancelRun` calls `runBus.cancel()` and then
  `runBus.complete()` (`server/src/modules/reviews/service.ts:86-91`), and `complete()` deletes the cancel flag
  (`server/src/platform/sse.ts:79`). A single-pass run checks cancellation only before its one model call
  (`reviewer-core/src/review/run.ts:192-194`), and the executor then persists `done` over the cancelled row
  (`server/src/modules/reviews/run-executor.ts:283-324`). → T4 discards the outcome when the bus reports the run
  cancelled or already completed after `reviewPullRequest` returns. Feasible as written.
- MAR-AC22: reviewer-core already estimates tokens per prompt section (`reviewer-core/src/prompt.ts:215-221`) and
  sees each call's tokens and cost (`run.ts:206-224`), but `ReviewOutcome` returns only sums. → T1 adds `calls[]` and
  `sections[]` to the outcome (additive, no behaviour change). This is within "per-call usage in the review outcome"
  (DEC4); `sections` is the same kind of read-only observability.
- MAR-AC29: suppression runs in the server after reviewer-core has computed the score from the kept findings
  (`run.ts:292`), so the stored score would still count suppressed findings. → Rec (default taken): T1 exports the
  existing pure `scoreFromFindings` (`reviewer-core/src/review/reduce.ts:27`) from `reviewer-core/src/index.ts`, and T4
  recomputes score and blockers after suppression. This is one additive export outside the spec's stated reviewer-core
  boundary (memory section + per-call usage). If the owner refuses it, the score keeps counting suppressed findings.
- MAR-AC13 and the live-status budget: the NFR describes SSE with a 4 s polling fallback. → Rec (default taken): the
  multi-agent page polls `GET /multi-agent-runs/:id` every 1.5 s while the run is running (worst case about 1.5 s plus
  a read of ≤ 500 ms, inside the 2 s budget). The trace drawer keeps its SSE live log. The rejected option, one
  EventSource per column with refetch on terminal events, needs more code for the same budget. If the owner wants SSE
  per column, that goes back to the spec as a WHAT question.
- MAR-AC34: the apply request carries `based_on_report_at`, but `CuratorResult` has no timestamp the client could echo.
  → Rec (default taken): T1 adds `generated_at: string` (server time of the dry run) to `CuratorResult`. This is an
  A-owned contract, and the client sends it back as `based_on_report_at`.
- MAR-AC7: toasts are text only (`client/src/lib/toast.tsx:15-20`), but the row toast must link to the run. → T3 adds
  an optional `action { label, href }` to the toast API, backward compatible.
- MAR-AC3 edge "PR never opened": PR files are synced only by the pulls routes (`server/src/modules/pulls/routes.ts:230`),
  which reviews cannot import (R8). → The client calls `GET /pulls/:id` before starting a run from a dashboard row or
  from Configure run. On the server, T4 fails every agent run of a multi-run with "empty diff" when the diff has 0 files.
  The legacy request forms keep today's behaviour (MAR-AC4).
- MAR-AC31: embeddings need `EMBEDDINGS_ENABLED` and an OpenAI key (`server/src/platform/container.ts:263-275`). This
  dev env has only an OpenRouter key (server INSIGHTS 2026-11-30), so the live check shows "keyword". Semantic ranking is
  proved by an integration test with `MockEmbedder`.
- Rec (out of scope, no task): `POST /runs/:id/cancel` and `GET /runs/:id/trace` are not workspace-scoped
  (`server/src/modules/reviews/routes.ts:116-128`). The spec's tenancy NFR does not list them; fix them when roles or
  multiple workspaces arrive.

## HOW decisions
- Multi-runs reuse `POST /pulls/:id/review` with `RunRequest.agentIds`. No new trigger route is added. (spec contract;
  default, not questioned)
- Fan-out is `Promise.allSettled` over the existing per-agent body in `executeRuns`, for every request form. The legacy
  `all` form becomes parallel too; its response is unchanged. Rejected: a queue, or worktrees (spec Non-goals). (default)
- Live status: polling at 1.5 s while running, plus the drawer's existing SSE. See the feasibility notes. (default, flagged)
- Estimates come from a new read `GET /agent-estimates` returning `AgentEstimate[]`. Rejected: the reference's extension
  of the widely used `Agent` contract with estimate fields. (default)
- Finding groups and takes are computed on read by pure functions. Nothing is stored. (default)
- Memory is a new server module with a facade on the container (`container.memory`), following the existing
  `container.intent` / `container.projectContext` pattern. Reviews consumes only that facade (R8). (default)
- Memory is selected once per execution, and the same entries go to every agent of the run (DEC14). Dismissal anchors
  are read once as well. (default)
- Suppression runs in the server after reviewer-core returns, so after grounding and the scope gate. Score and blockers
  are then recomputed with the exported `scoreFromFindings`. (default, flagged)
- Redaction is one pure function, `server/src/platform/redact.ts`, applied at three points:
  `RunBus.publish` (SSE plus the buffered log of every run), trace save (prompt blocks, raw output, log, error), and
  memory save (content). The text sent to the model is never redacted. (default)
- Memory search: membership is always decided by keywords (DEC2). When an embedder is available, ranking uses one batch
  embedding call per query (the query plus at most 50 keyword matches), and the badge says "semantic". The existing
  `memory.embedding` column stays unused. Rejected: embedding at save time (re-embedding on edit and merge, stale
  vectors). (default)
- Curator proposal ids are deterministic (`<reason>:<sorted entry ids>`), and no report is stored. Apply recomputes the
  report and answers 409 when an entry's `updated_at` is later than `based_on_report_at`. (default)
- Learn is idempotent through the new `memory.finding_id` column (active entries). No unique index, because restore
  could collide with it. The UI disables Learn while the request is pending. (default)
- Client placement (STR-1): `RunTraceDrawer`, `FindingCard`, `EvalCasePreviewModal` and the new `AgentPicker` live in
  `client/src/components/`, because unrelated routes use them. Moves use plain `mv`. (default)
- `/multi-agent` is one page with its state in the URL: `run`, `new`, `pr`, `agents`, `view`, `trace` (DATA-4: the
  Columns/Tabs choice survives reload). (default)
- `INSIGHTS.md` files are owned by no task. Implementers list insight candidates in their report, and the main session
  runs `engineering-insights` once after the run. (default)

## Affected modules & contracts
- server / reviews: agent-set request, multi-run records, parallel executor, estimates, multi-run reads with grouping,
  trace enrichment, redaction of streamed and stored text, memory pull, suppression, and the `learn` finding action.
- server / memory (new): store, relevance selection, search, edit, archive and restore, curator, the facade for reviews,
  and routes.
- server / platform: `redact.ts` (new, pure), the `sse.ts` publish hook, and the `container.ts` memory getter.
- server / db: migration 0017 (additive).
- reviewer-core: `ReviewOutcome.calls` and `ReviewOutcome.sections`; the memory block wrapped as untrusted; the
  `scoreFromFindings` export.
- client: the shared run-trace drawer (moved, enriched, "Stop run"); the shared AgentPicker in three places; links to
  multi-runs on the PR page; the `/multi-agent` page; the shared FindingCard with Learn and Reply; the `/memory` page;
  the sidebar GLOBAL section.
- mcp-server: unchanged. Its `{agentId}` call must keep working (MAR-AC4).
- Contracts (`@devdigest/shared`, server copy plus a verbatim client mirror; the 5 files are identical today):
  - `platform.ts` RunRequest: `+ agentIds?: string[]` (1–10, distinct), exactly one form.
  - `review-api.ts`: `ReviewRunResponse.multi_run_id: string | null`.
  - `trace.ts`: `RunSummary.multi_run_id: string | null`. `MemoryPulled` gains optional `id`, `scope` and `kind`.
    `RunTrace` gains optional `prompt_tokens`, `calls`, `grounding_dropped` and `suppressed`.
  - `observability.ts` Multi-Agent and Curator blocks: `AgentColumn` (+cancelled, error, tokens), `ConflictTake`
    (+no_result, finding_ids), `Conflict` (+end_line, divergent), `MultiAgentRun` (+pr_title, repo_id, repo_full_name,
    status, cost_complete), new `MultiAgentRunStatus`, `MultiAgentRunSummary`, `AgentEstimate`, `CuratorProposal`,
    `CuratorApplyRequest`, and changed `CuratorResult` (+proposals, +generated_at). The AgentStats block is not touched.
  - `knowledge.ts` Memory block: `MemorySource` (+optional provenance), new `MemoryState`, `MemoryEvent`, `MemoryEntry`,
    `LearnRequest`, `LearnResponse`, `MemoryUpdate`, `MemoryListQuery`, `MemoryList`.

## Architecture changes
- `server/src/modules/reviews/routes.ts` (driving): agent-set parsing → 400 `invalid_run_request`; new reads
  `GET /agent-estimates`, `GET /multi-agent-runs`, `GET /multi-agent-runs/:id`; `POST /findings/:id/learn`.
- `server/src/modules/reviews/service.ts` (application, legacy Container-based; already in the baseline): resolve the
  agent set, create the multi-run, reads, learn. No new outward edges.
- `server/src/modules/reviews/run-executor.ts` (no role; R4 applies): parallel fan-out, memory, suppression, trace
  extras, cancel discard.
- `server/src/modules/reviews/domain/*.ts` (domain, pure): `finding-groups.ts`, `multi-run.ts`, `estimates.ts`,
  `suppression.ts`, `trace-extras.ts`.
- `server/src/modules/reviews/repository/multi-run.repo.ts` (infra): multi-run create (transaction), list, aggregate,
  recent done runs per agent. It returns domain or contract types (R4).
- `server/src/modules/memory/**` (new onion module): `constants.ts`, `domain/{relevance,search,curator,policy}.ts`,
  `ports.ts`, `types.ts` (public `MemoryFacade`), `repository.ts` + `mapper.ts`, `service.ts` (narrow deps), `wiring.ts`,
  `routes.ts`.
- `server/src/platform/container.ts` (composition root): `get memory(): MemoryFacade` and `ContainerOverrides.memory`.
- `server/src/platform/redact.ts` (pure util) and `server/src/modules/_shared/finding-similarity.ts` (pure, used by
  reviews and memory).
- Client RSC boundary: the new `page.tsx` files are thin server entries (pattern `client/src/app/eval/page.tsx`); views
  are `'use client'` and wrapped in `<Suspense>` because they read `useSearchParams`.

API surface (fixed here so the parallel tasks agree):

| Route | Owner | Request → response |
|---|---|---|
| `POST /pulls/:id/review` | T4 | `RunRequest` → `ReviewRunResponse` (`multi_run_id` null for legacy forms); 400 `invalid_run_request`; 429 |
| `GET /agent-estimates` | T4 | → `AgentEstimate[]` (every agent of the workspace; `sample_runs: 0` → nulls) |
| `GET /multi-agent-runs` | T4 | → `MultiAgentRunSummary[]` (≤ 10, newest first) |
| `GET /multi-agent-runs/:id` | T4 | → `MultiAgentRun`; 404 for another workspace |
| `POST /findings/:id/learn` | T4 | `LearnRequest` → `LearnResponse`; 422 `finding_not_triaged` / `wide_scope_unconfirmed`; 404 |
| `GET /memory?scope=a,b&kind=a,b&include_stale=&include_archived=&q=` | T2 | → `MemoryList` |
| `PATCH /memory/:id` | T2 | `MemoryUpdate` → `MemoryEntry`; 422 `wide_scope_unconfirmed` |
| `DELETE /memory/:id` | T2 | archives → `MemoryEntry` (state `archived`) |
| `POST /memory/:id/restore` | T2 | → `MemoryEntry` (state `active`, unchanged content) |
| `POST /memory/curator/dry-run` | T2 | → `CuratorResult` (`dry_run: true`, `generated_at`) |
| `POST /memory/curator/apply` | T2 | `CuratorApplyRequest` → `CuratorResult` (`dry_run: false`); 409 `memory_changed` |
| `POST /pulls/:id/comments` | existing | Reply to author, unchanged (DEC1) |
| `POST /runs/:id/cancel`, `GET /runs/:id/trace`, `GET /pulls/:id/runs` | existing | unchanged routes; trace and run rows carry the new fields |

```mermaid
sequenceDiagram
  participant UI as Picker / Configure run (client)
  participant R as reviews routes + service
  participant DB as Postgres
  participant EX as run-executor
  participant M as container.memory (memory module)
  participant RC as reviewer-core
  participant BUS as RunBus (SSE, redacts on publish)
  UI->>R: POST /pulls/:id/review {agentIds}
  R->>DB: tx: multi_agent_runs + agent_runs(multi_run_id)
  R-->>UI: {runs, multi_run_id} (no model call yet)
  EX->>DB: diff once, intent once
  EX->>M: selectForRun + learnedDismissals (once; marks used)
  par Promise.allSettled per agent
    EX->>RC: reviewPullRequest(memory as untrusted)
    RC-->>EX: review, dropped, calls, sections
    EX->>EX: cancel check, suppress, rescore, redact trace
    EX->>DB: review, kept findings, agent_run, trace
    EX-->>BUS: live events
  end
  UI->>R: GET /multi-agent-runs/:id every 1.5 s while running
  R->>DB: aggregate → columns, totals, finding groups
```

## Phased tasks

### Phase 1 — Foundation   (runs: sequential, T1 alone)
- **T1 — Contracts, migration 0017, engine outcome, shared pure helpers**
  - **Satisfies:** support (the contracts, schema and helpers T2–T5 build on); MAR-AC22 (per-call usage and prompt-section
    estimates in the outcome); MAR-AC27 (memory reaches the prompt only through `wrapUntrusted`); MAR-AC24 (the redaction
    function); MAR-AC16 (the substance rule shared by grouping, suppression and the curator)
  - **Action:**
    1. Contracts, server copy first (`server/src/vendor/shared/contracts/`), exactly the shapes in the spec's
       "Contracts" section plus `CuratorResult.generated_at`:
       - `platform.ts`: add `agentIds: z.array(z.string().min(1)).min(1).max(10).optional()` to `RunRequest`. A
         `superRefine` enforces exactly one form (`agentId` / `all: true` / `agentIds`) and distinct `agentIds`.
       - `review-api.ts`: add `multi_run_id: z.string().nullable()` to `ReviewRunResponse`.
       - `trace.ts`: `RunSummary.multi_run_id: z.string().nullable()`. `MemoryPulled` gains `id`, `scope` and `kind`,
         all optional; import `MemoryScope` and `MemoryKind` from `./knowledge.js`. `RunTrace` gains optional
         `prompt_tokens: z.record(z.string(), z.number().int().min(0))`, `calls[] {label, tokens_in, tokens_out,
         cost_usd: number|null, ms}`, `grounding_dropped[] {title, file, start_line, end_line, reason}` and
         `suppressed[] {title, file, start_line, memory_id}`.
       - `observability.ts`: Multi-Agent block and Curator block only, as listed under "Affected modules & contracts".
         Fix the header comment's route names (it names `POST /pulls/:id/multi-agent-run`). Do not touch AgentStats.
       - `knowledge.ts`: Memory block only, as listed above. The wide-scope rule is NOT a Zod refine, because it must
         answer 422 through the domain policy.
       - Copy the 5 changed files verbatim into `client/src/vendor/shared/contracts/`; they are identical today.
         Confirm with `diff -ru server/src/vendor/shared client/src/vendor/shared` → no output.
    2. Keep typecheck green: in `server/src/modules/reviews/repository/run.repo.ts` `listRunsForPull`, map
       `multi_run_id: run.multiRunId`. Add `multi_run_id: null` to the existing `RunSummary` fixtures in
       `FindingsTab.test.tsx`, `FindingsTab/helpers.test.ts`, `RunHistory.test.tsx` and `PrBriefSection.test.tsx`. This
       only fixes types; no new assertions.
    3. DB schema:
       - `server/src/db/schema/runs.ts`: `agentRuns.multiRunId = uuid('multi_run_id').references(() =>
         multiAgentRuns.id, { onDelete: 'set null' })`, plus index `agent_runs_multi_run_idx`; on `multiAgentRuns`,
         index `multi_agent_runs_ws_ran_idx (workspace_id, ran_at)`.
       - `server/src/db/schema/knowledge.ts` `memory`: `state text enum ['active','archived'] not null default
         'active'`, `history jsonb not null default '[]'`, `findingId uuid('finding_id')` (no FK: provenance outlives a
         deleted run), plus index `memory_ws_finding_idx (workspace_id, finding_id)`.
       - Then run `pnpm --dir server db:generate` → `server/src/db/migrations/0017_*.sql` + `meta/0017_snapshot.json` +
         a journal entry. Read the SQL: ADD COLUMN / ADD CONSTRAINT / CREATE INDEX only, constant defaults, no DROP or
         type change.
       - Apply only to the isolated DB:
         `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_review pnpm --dir server db:migrate`.
    4. reviewer-core:
       - `src/review/run.ts`: `ReviewOutcome` gains `calls: { label; tokensIn; tokensOut; costUsd: number|null; ms }[]`
         (one per chunk call, collected in the existing loop) and `sections: PromptSectionStat[]` (sections of the
         assembly that `assembly` reports).
       - `src/prompt.ts`: render the memory block as
         `push('memory', 'memory', false, '## Relevant memory\n' + wrapUntrusted('memory', memoryBlock))`. Keep
         `assembly.memory` as the raw block, and change the `PromptParts.memory` doc to "untrusted".
       - `src/index.ts`: export `scoreFromFindings`.
       - Update the memory line in `docs/agent-prompts/README.md:50` to say "untrusted, wrapped".
    5. Pure helpers:
       - `server/src/platform/redact.ts`: `redactSecrets(text: string): string` replaces every NFR secret type
         (private-key blocks, AWS access keys, GitHub tokens, Slack tokens, npm tokens, Stripe secret keys,
         OpenAI/OpenRouter/Anthropic keys, Google API keys, JWTs, DB URLs with credentials, generic
         `secret|token|password|api_key` assignments of ≥ 8 chars) with `[REDACTED:<type>]`. It is idempotent.
       - `server/src/modules/_shared/finding-similarity.ts`: `sameSpot(a, b)` (same file and inclusive overlap of
         `start_line..end_line`), `titleWords()`, `titleJaccard()`, and `similarSubstance(a, b)` (same category OR title
         Jaccard ≥ `SUBSTANCE_JACCARD = 0.3`, DEC13). Thresholds are exported and documented.
  - **Module:** server · reviewer-core · client (vendor mirror only)
  - **Type:** core + backend
  - **Skills to use:** zod, typescript-expert, drizzle-orm-patterns, postgresql-table-design, onion-architecture
  - **Owned paths:** `server/src/vendor/shared/contracts/{platform,review-api,trace,observability,knowledge}.ts`,
    `client/src/vendor/shared/contracts/{platform,review-api,trace,observability,knowledge}.ts`,
    `server/src/db/schema/runs.ts`, `server/src/db/schema/knowledge.ts`, `server/src/db/migrations/0017_*.sql`,
    `server/src/db/migrations/meta/0017_snapshot.json`, `server/src/db/migrations/meta/_journal.json`,
    `server/src/modules/reviews/repository/run.repo.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/prompt.ts`,
    `reviewer-core/src/index.ts`, `docs/agent-prompts/README.md`, `server/src/platform/redact.ts`,
    `server/src/modules/_shared/finding-similarity.ts`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsTab/FindingsTab.test.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsTab/helpers.test.ts`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.test.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection/PrBriefSection.test.tsx`
  - **Depends-on:** none
  - **Risk:** medium (the contract change ripples through 3 packages; first migration of the branch)
  - **Known gotchas:**
    - A reviewer-core type change can pass every typecheck and still break `server/test/*` at runtime (server
      `tsconfig` covers only `src/**`; root INSIGHTS 2026-12-06). Run the server unit suite, not only typechecks.
      `server/test/prompt-structured.test.ts:14` and `prompt-callers.test.ts:10` pass `memory`, so keep them green.
    - `RunRequest` with a refine becomes a `ZodEffects`. `grep -rn "RunRequest\.\(shape\|extend\|pick\)"` must find
      nothing.
    - Migration numbers are per branch. Worktree B regenerates its own migration after merging A (server INSIGHTS
      2026-11-29). Never hand-renumber, and never edit 0000–0016.
    - `db:migrate` prints `reportDependentObjects` NOTICEs from 0014. They are harmless (server INSIGHTS 2026-12-13).
    - dotenv never overrides an exported variable, so always export `DATABASE_URL` in the same command. `db:generate`
      needs no DB.
    - Domain files may import `platform/redact.ts` and `modules/_shared/*` (neither is in `PLATFORM_IO`,
      `server/.dependency-cruiser.cjs:31`).
  - **Acceptance:**
    - `pnpm --dir server typecheck`, `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'` and
      `pnpm --dir server arch:check` are green.
    - `npm --prefix reviewer-core run typecheck` and `npm --prefix reviewer-core test` are green.
    - `pnpm --dir client typecheck`, `pnpm --dir client lint` and `pnpm --dir client test` are green.
    - `pnpm --dir mcp-server typecheck` and `pnpm --dir mcp-server test` are green.
    - `diff -ru server/src/vendor/shared client/src/vendor/shared` prints nothing.
    - `ls server/src/db/migrations/0017_*.sql` lists exactly one file.
    - `docker exec devdigest-postgres psql -U devdigest -d devdigest_review -tAc "select count(*) from drizzle.__drizzle_migrations"`
      prints 18.
    - `docker exec devdigest-postgres psql -U devdigest -d devdigest_review -tAc "\d agent_runs"` shows `multi_run_id`.

### Phase 2 — Memory and run UI on the PR page   (runs: parallel: T2 ∥ T3)
- **T2 — Memory module (server) and the Memory screen (client)**
  - **Satisfies:** MAR-AC25 (entry plus provenance, one entry per finding), MAR-AC26 (wide-scope rule for Learn and
    Edit), MAR-AC27 (relevance selection, caps, order, marked used), MAR-AC29 (learned-dismissal anchors), MAR-AC24
    (memory content redacted on save), MAR-AC30, MAR-AC31, MAR-AC32, MAR-AC33, MAR-AC34
  - **Action:** server first, then client.
    - Server, `server/src/modules/memory/`:
      - `constants.ts`: `MAX_PULLED_ENTRIES = 8`, `MAX_PULLED_TOKENS = 1500`, `STALE_DAYS = 60`,
        `MIN_SHARED_TERMS = 2`, `DUPLICATE_CONTENT_JACCARD = 0.6`, `SEARCH_RANK_LIMIT = 50`, `CONTENT_MAX = 2000`.
      - `domain/policy.ts`: `assertWideScopeConfirmed(scope, confirm)` throws `AppError('wide_scope_unconfirmed', …,
        422)`. Also `scopeCoversRepo(entry, repoId)` (`repo` only for its repo id; `global`/`team` for every repo,
        DEC14) and `isStale(entry, now)` (unused > 60 d, or never used and created > 60 d ago).
      - `domain/relevance.ts`: `diffSignals(diff: UnifiedDiff)` builds the changed paths plus a term set from paths and
        hunk text (identifiers split on camelCase / snake_case / `/.-`, ≥ 3 chars, stopwords dropped).
        `selectRelevant(entries, repoId, signals, estimateTokens)` keeps active entries that cover the repo and are
        either anchored to a changed file (any `sources[].file`) or share ≥ 2 terms. It ranks by anchor match, then
        confidence, then `last_used_at`, and caps at 8 entries and 1,500 tokens (DEC16).
      - `domain/search.ts`: keyword membership and score (term overlap with content and source titles), and cosine
        ranking.
      - `domain/curator.ts`: `buildCuratorReport(activeEntries, now)` returns duplicate proposals (overlapping scope +
        same decision + (`sameSpot` and `similarSubstance` from `_shared/finding-similarity`, or content Jaccard ≥ 0.6)
        → merge), stale proposals (→ archive), and conflict proposals (overlapping scope + same spot and substance +
        opposite decisions → archive the side the user picks). Each proposal carries the provenance of every entry
        involved. Ids are `<reason>:<sorted ids>`. The merged content is the content of the most confident entry
        (newest on ties); its sources are the union.
      - `ports.ts`: `MemoryStore` (insert, findActiveByFinding, list, listActiveCovering, getById, update + event,
        archive(ids, event), restore(id, event), markUsed(ids, at), applyCurator(plan) in one transaction,
        lastCuratedAt), `EmbedPort` (`(texts) => Promise<number[][] | null>`), and `Clock`.
      - `repository.ts` + `mapper.ts`: Drizzle store. Every query is workspace-scoped. It joins `repos.full_name` and
        returns `MemoryEntry`, never rows (R4).
      - `service.ts`: `MemoryService` with narrow deps.
        - Facade methods, typed in `types.ts` as `MemoryFacade`:
          - `learn({ workspaceId, userId, repoId, findingId, request, source })`: redact, check wide scope, return the
            existing active entry for `finding_id` (`created: false`), else insert with `repo_id` set only for `repo`
            scope and history `[created]`.
          - `selectForRun({ workspaceId, repoId, diff })`: returns the `MemoryPulled`-ready entries and marks them used
            now.
          - `learnedDismissals({ workspaceId, repoId })`: returns `{ memory_id, file, start_line, end_line, title,
            category }` for active entries whose source decision is `dismissed`.
        - Screen methods:
          - `list(query)`: filters, stale, archived, keyword membership, semantic rank through one `EmbedPort` call
            when available, `search_mode`, counts per scope and kind computed before the scope and kind filters, and
            `last_curated_at` (the time of the last applied curator event).
          - `update` (redact, wide scope, history `edited`), `archive` (`archived`, reason "deleted by user"),
            `restore` (`restored`), `curatorDryRun` (`generated_at` = now, no writes), and `curatorApply` (recompute;
            any involved entry with `updated_at > based_on_report_at` → `AppError('memory_changed', …, 409)`; a merge
            inserts the merged entry and archives the originals with `merged` events and `related_ids`; archives
            record who, when and why).
      - `wiring.ts`: builds the store on `container.db`. `EmbedPort` = `container.embedder()` in try/catch → `null`.
        Redaction comes from `platform/redact.ts`, and token estimates from reviewer-core's `estimateTokens`.
      - `routes.ts`: the 6 memory routes in the API surface table. Zod `schema: { params, body, querystring }`
        (comma lists parsed with `z.preprocess`); `getContext` → one service call.
      - `server/src/platform/container.ts`: `memory?: MemoryFacade` in `ContainerOverrides`, and a lazy
        `get memory()` built by `createMemoryService(this)`.
      - `server/src/modules/index.ts`: one import and the `memory` entry.
    - Client:
      - `client/src/app/memory/page.tsx` is a thin server entry with metadata.
      - `client/src/app/memory/_components/MemoryView/` (`MemoryView.tsx` `'use client'` under `<Suspense>`,
        `FilterSidebar.tsx`, `MemoryCard.tsx`, `DetailPane.tsx` with Edit form and Delete, `CuratorPanel.tsx`,
        `helpers.ts`, `constants.ts`, `styles.ts`) follows the design `screen_memory.jsx`:
        - filters Scope and Kind with live counts, Freshness "Show stale (>60d)", and "Show archived" with Restore;
        - search with a "semantic" / "keyword" badge from `search_mode`;
        - header "{n} entries · last curated {date | never}";
        - cards (kind pill, scope badge, confidence, content, source PR chips, last-used date);
        - a detail pane (CONFIDENCE / SCOPE / UPDATED, "Source contexts" cards). Edit reveals the "Apply to every
          repository in this workspace" checkbox for `global` / `team`;
        - "Run curator" → a dry-run report grouped by reason → select proposals (and the side to archive for
          conflicts) → Apply. A 409 shows "Run the curator again".
        - Filters and query live in the URL.
      - Data: `client/src/lib/queries/memoryQueries.ts` (`all()`, `list(filters)`) and `memoryMutations.ts` (update,
        archive, restore, curatorDryRun, curatorApply, each invalidating `memoryQueries.all()`). Hooks, one per file:
        `useGetMemoryList.ts`, `useUpdateMemory.ts`, `useArchiveMemory.ts`, `useRestoreMemory.ts`,
        `useRunMemoryCurator.ts`, `useApplyMemoryCurator.ts`.
      - Messages: `client/messages/en/memory.json`. Replace "pgvector · semantic" with the DEC2 header, and add the
        curator, archive, restore and search-mode strings.
  - **Module:** server + client
  - **Type:** backend + ui
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, security,
    react-frontend-architecture, next-best-practices, react-best-practices, typescript-expert
  - **Owned paths:** `server/src/modules/memory/**`, `server/src/platform/container.ts` (memory getter and override
    only), `server/src/modules/index.ts` (memory line only), `client/src/app/memory/**`,
    `client/src/lib/queries/memoryQueries.ts`, `client/src/lib/queries/memoryMutations.ts`,
    `client/src/lib/hooks/useGetMemoryList.ts`, `client/src/lib/hooks/useUpdateMemory.ts`,
    `client/src/lib/hooks/useArchiveMemory.ts`, `client/src/lib/hooks/useRestoreMemory.ts`,
    `client/src/lib/hooks/useRunMemoryCurator.ts`, `client/src/lib/hooks/useApplyMemoryCurator.ts`,
    `client/messages/en/memory.json`
  - **Depends-on:** T1
  - **Risk:** high (largest slice; new module plus a new screen)
  - **Known gotchas:**
    - Follow the onion shape of a port-based module (`server/src/modules/eval/`, `intent/`): `service.ts` never
      imports `platform/container.ts` or the repository (R3), routes never import the store (R2), and the store returns
      `MemoryEntry` (R4).
    - The container-getter wiring shows a type-only `no-circular` warning, as repo-intel's does. That is expected; do
      not restructure (server INSIGHTS 2026-11-29).
    - Memory content is untrusted and model-derived. Render it through `@/components/DocMarkdown/DocMarkdown`, which
      refuses `//` and `javascript:` links (client INSIGHTS 2026-12-06). Never use raw HTML.
    - Keep `{` and `<word>` out of message text, then grep test stderr for `IntlError` (client INSIGHTS 2026-12-14).
    - Biome: a labelled skeleton needs `role="status"`, `<pre aria-label>` is an error, and checkbox groups use a
      `<fieldset>` (client INSIGHTS 2026-11-29, 2026-12-13). Run `pnpm --dir client lint`.
    - `useSearchParams` needs a `<Suspense>` boundary under the server `page.tsx`.
    - Defined colour tokens are `--ok` / `--crit` / `--warn` / `--text-muted`. `--success` and `--danger` are undefined
      (client INSIGHTS 2026-12-14). Kind colours come from the design table.
    - `container.embedder()` throws when embeddings are disabled. Catch it and fall back to keyword mode; never log the
      key.
    - The reference branch has no memory work at all. Nothing to port.
  - **Acceptance:**
    - Server typecheck, unit suite and `arch:check` are green, with no new violation from `src/modules/memory` (judge
      the module alone with `--max-depth 1`, server INSIGHTS 2026-11-29).
    - Client typecheck, lint and test are green, and `pnpm --dir client test 2>&1 | grep -c IntlError` prints 0.
    - `grep -rn "container\b" server/src/modules/memory/service.ts` finds nothing.
    - The facade `MemoryFacade` exists in `server/src/modules/memory/types.ts` with `learn`, `selectForRun` and
      `learnedDismissals`.
    - Named tests from the test-writer pass: `server/test/memory-relevance.test.ts`, `server/test/memory-curator.test.ts`,
      `server/test/memory.it.test.ts`, `client/src/app/memory/_components/MemoryView/MemoryView.test.tsx` (see AC coverage).

- **T3 — Shared run UI: trace drawer, agent picker, multi-run links and data layer (client)**
  - **Satisfies:** MAR-AC5, MAR-AC6, MAR-AC7, MAR-AC14 (one shared drawer), MAR-AC20, MAR-AC21 (Stop run), MAR-AC22
    (drawer sections), MAR-AC23 (run cost "—"), MAR-AC28, MAR-AC9 (per-agent "~Ns" / "no history" in the picker)
  - **Action:**
    1. Move `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**` to
       `client/src/components/RunTraceDrawer/**` with plain `mv`. Fix the imports inside it to `@/…` and the `vi.mock`
       specifiers in the moved tests. Import it as `@/components/RunTraceDrawer/RunTraceDrawer` from the PR page.
    2. Enrich the drawer. Every new section is hidden when its trace field is absent (legacy traces):
       - footer "Stop run" while `running` (existing `useCancelRun`);
       - Configuration "Memory pulled: N items";
       - Prompt assembly per-block tokens from `trace.prompt_tokens` (fallback: the existing client estimate);
       - a "Memory" prompt block listing each pulled entry's kind, scope and content as plain text;
       - "Model calls" (label, tokens in→out, cost via `formatCost`, ms);
       - "Grounding" ("{kept}/{total} passed" plus each dropped finding and reason);
       - "Suppressed" (title, file:line, memory id).
    3. New shared `client/src/components/AgentPicker/` (`AgentPicker.tsx`, `helpers.ts`, `constants.ts`, `styles.ts`),
       following design `components2.jsx` `RunReviewDropdown`:
       - a bespoke 288 px panel (not `Dropdown`) with header "Pick agents to run", "Select all" / "Clear", and one
         checkbox row per enabled agent, all checked by default, with "~Ns" or "no history";
       - a button "Select an agent" (disabled) / "Run <name>" / "Run multi-agent review (N)", and a "Configure agents…"
         link to `/agents`;
       - Escape closes and returns focus to the trigger, and outside click closes;
       - agents and estimates are fetched only while the panel is open;
       - props `{ onConfirm(agentIds), kind, size, pending, warnMerged? }`.
    4. Mount the picker in three places:
       - `PrDetailHeader.tsx` replaces `RunReviewDropdown`, then delete `.../_components/RunReviewDropdown/**`
         including its obsolete test. Confirm → `useStartMultiAgentRun`, then the existing `onRunStart` /
         `onRunsStarted`. `page.tsx` also invalidates the run history.
       - Dashboard `PRRow.tsx`: ghost kind, 0.55 opacity, opaque on row hover, above the stretched link. It starts with
         `syncFirst: true`, then calls `notify.success(…, { action: { label: "Open", href: "/multi-agent?run=<id>" } })`
         with "Started {n} agents on #{N}" (DEC11).
       - Agent Editor header in `client/src/app/agents/[id]/page.tsx`: replace "Run on a PR…". Confirm →
         `router.push('/multi-agent?new=1&agents=<ids>')` (DEC11).
    5. Multi-run links: in `RunHistory.tsx` (timeline row) and `ReviewRunAccordion.tsx` (card, via the run id →
       `multi_run_id` map that `FindingsTab.tsx` passes from `prRuns`), add a link "Multi-agent run" to
       `/multi-agent?run=<id>`. `RunStatus.tsx` shows the same link while a run of a multi-run is live (MAR-AC6).
    6. Data layer:
       - `client/src/lib/queries/multiAgentQueries.ts`: `all()`, `estimates()` → `GET /agent-estimates`, `recent()` →
         `GET /multi-agent-runs`, and `detail(id)` → `GET /multi-agent-runs/:id` with
         `refetchInterval: q => q.state.data?.status === 'running' ? 1500 : false`.
       - `client/src/lib/queries/multiAgentMutations.ts`: `start({ prId, agentIds, syncFirst? })`. When `syncFirst`, it
         first calls `GET /pulls/:id` (PR files sync), then posts `{ agentIds }`. It invalidates
         `multiAgentQueries.all()`.
       - Hooks: `useGetAgentEstimates.ts`, `useGetMultiAgentRuns.ts`, `useGetMultiAgentRun.ts`,
         `useStartMultiAgentRun.ts`.
    7. `client/src/lib/toast.tsx`: optional `action { label, href }` on a toast, rendered as a link. The existing calls
       are unchanged.
    8. Messages: `prReview.json` (`runReview` block → picker labels, started toast, multi-run link) and `runs.json`
       (`drawer`, `trace`, `stats` blocks → Stop run, Model calls, Grounding, Suppressed, Memory). The Agent Editor
       strings also go here, never into `agents.json` (owned by B).
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, next-best-practices, react-best-practices, typescript-expert
  - **Owned paths:** `client/src/components/RunTraceDrawer/**`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**` (removed by the move),
    `client/src/components/AgentPicker/**`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/**` (removed),
    `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsTab/FindingsTab.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunStatus/RunStatus.tsx`,
    `client/src/app/repos/[repoId]/pulls/_components/PRRow/PRRow.tsx`, `client/src/app/repos/[repoId]/pulls/styles.ts`,
    `client/src/app/repos/[repoId]/pulls/page.tsx`, `client/src/app/agents/[id]/page.tsx` (header block only),
    `client/src/lib/queries/multiAgentQueries.ts`, `client/src/lib/queries/multiAgentMutations.ts`,
    `client/src/lib/hooks/useGetAgentEstimates.ts`, `client/src/lib/hooks/useGetMultiAgentRuns.ts`,
    `client/src/lib/hooks/useGetMultiAgentRun.ts`, `client/src/lib/hooks/useStartMultiAgentRun.ts`,
    `client/src/lib/toast.tsx`, `client/messages/en/prReview.json`, `client/messages/en/runs.json`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:**
    - After moving a folder, a co-moved test's `vi.mock("../../…")` silently stops intercepting, and the real hook
      runs ("No QueryClient set"). Re-point mocks to the specifiers the components import (reference branch
      `upstream/lesson-7-lab/multiagents-finish` client INSIGHTS, cf47df3).
    - The stock `Dropdown` closes on every item click (`client/src/vendor/ui/kit/Dropdown.tsx:189`), so it cannot host
      a checkbox list. Build a bespoke panel.
    - Anything clickable above a `.dd-stretch` row needs `position: relative; z-index: 2`, and the PR title must stay
      the link's only child, because e2e clicks it by text (client INSIGHTS 2026-11-29).
    - Don't add transform, animation or `contain` to PR rows or the table card: it would clip and misplace the
      fixed-position findings popover (client INSIGHTS 2026-11-29).
    - Toast is `role="status"`. Inline errors use `role="alert"` (client INSIGHTS 2026-11-29).
    - No `useEffectEvent` (it breaks the SSR React of Next 15.5, client INSIGHTS 2026-11-30). Use a latest-callback ref.
    - `formatTokens` and `formatCost` live in `client/src/lib/format.ts`. Unknown cost is "—", never `$0`.
    - The legacy hooks in `client/src/lib/hooks/reviews.ts` use inline keys (`["pr-runs", prId]`). Invalidate them
      only through the existing page callbacks; do not migrate the file.
    - The reference branch keeps the picker inside the PR route and derives estimates from an extended `Agent`
      contract. We use a shared `src/components/AgentPicker` and `GET /agent-estimates` instead.
  - **Acceptance:**
    - Client typecheck, lint and test are green, and the `IntlError` grep prints 0.
    - `grep -rn "pulls/\[number\]/_components/RunTraceDrawer\|RunReviewDropdown" client/src` finds nothing.
    - Named tests from the test-writer pass: `client/src/components/AgentPicker/AgentPicker.test.tsx`,
      `client/src/components/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx` (extended),
      `client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.test.tsx` (extended).

### Phase 3 — Multi-agent engine and the Multi-Agent Review page   (runs: parallel: T4 ∥ T5)
- **T4 — Multi-agent runs, grouping, trace, redaction, memory pull, suppression and Learn (server reviews)**
  - **Satisfies:** MAR-AC1, MAR-AC2, MAR-AC3, MAR-AC4, MAR-AC9 (means), MAR-AC11 (recent list API), MAR-AC13 (status
    read), MAR-AC16, MAR-AC17, MAR-AC21 (cancel discard), MAR-AC22 (trace fields), MAR-AC23 (API totals), MAR-AC24
    (trace, log and stream redaction), MAR-AC25 (learn action), MAR-AC26 (422 passthrough), MAR-AC27 (pull + trace +
    used), MAR-AC29
  - **Action:**
    1. Request (`routes.ts`, `service.ts`):
       - `RunRequest.safeParse(req.body ?? {})`; failure → `AppError('invalid_run_request', …, 400)`. Without this, a
         ZodError would answer 422 (`server/src/app.ts:153`).
       - `resolveTargets` gains `agentIds`: every id must be an agent of the workspace, else 400
         `invalid_run_request`.
       - `runReview` with `agentIds` calls the new `repo.createMultiRunWithRuns` (one `db.transaction`: the
         `multi_agent_runs` row plus `agent_runs` with `multi_run_id`), then returns `multi_run_id`. The legacy forms
         keep today's path and return `multi_run_id: null`.
    2. Executor (`run-executor.ts`):
       - `executeRuns(…, multiRunId)` loads the diff once and logs one `review: diff loaded` line.
       - A multi-run with 0 changed files → `failAll('Empty diff: the PR has no changed files')`.
       - Intent once (unchanged). Then, once, `container.memory.selectForRun` and `container.memory.learnedDismissals`;
         either failing → `runLog.info('memory unavailable — reviewing without memory')` and `[]`.
       - Fan-out is `Promise.allSettled(jobs.map(...))` around the existing per-job body.
       - In `runOneAgent`:
         - pass `memory` lines (`[kind · scope] content`);
         - after `reviewPullRequest`, throw `RunCancelledError` when `runBus.isCancelled(runId) ||
           runBus.isComplete(runId)`, so the result is discarded;
         - run `suppress(outcome.review.findings, anchors)`, then compute score with `scoreFromFindings(kept)` and
           blockers on `kept`, and persist the kept findings only;
         - the trace gains `memory_pulled` (also in `traceFromBuffer`), `prompt_tokens` (from `outcome.sections`),
           `calls`, `grounding_dropped` (from `outcome.dropped`) and `suppressed`;
         - `redactSecrets` applies to every `prompt_assembly` field, `raw_output`, `log[].msg` and stored `error` text.
    3. `server/src/platform/sse.ts` `publish`: `msg = redactSecrets(msg)` before buffering and emitting. This covers
       SSE and every persisted log.
    4. Domain (pure, `server/src/modules/reviews/domain/`):
       - `finding-groups.ts`: union-find over `sameSpot && similarSubstance` gives transitive, deterministic groups,
         sorted by file, line, then id. Takes are one per agent run of the roster (the multi-run's agent runs, not the
         agents that produced findings): flagged → highest severity, its own title and `finding_ids`; a done agent that
         did not flag → `ignored`; failed, cancelled or still running → `no_result`. `divergent` is false only when
         every finished agent flagged with one severity. Originals are never mutated.
       - `multi-run.ts`: status (running if any running; done if all done; failed if none done; else partial),
         wall-clock `total_duration_ms`, `total_cost_usd` (sum of known costs) and `cost_complete`, and the columns.
       - `estimates.ts`: mean duration and mean non-null cost over each agent's last 10 `done` runs, plus `sample_runs`.
       - `suppression.ts`: a finding is suppressed when it hits a dismissal anchor by `sameSpot && similarSubstance`;
         it then gets `{ title, file, start_line, memory_id }`.
       - `trace-extras.ts`: maps sections, calls and dropped findings to the trace shapes, and redacts the assembly.
    5. Reads:
       - `GET /agent-estimates`.
       - `GET /multi-agent-runs` (≤ 10 newest; PR number and title, repo full name, agent count, derived status).
       - `GET /multi-agent-runs/:id`: an aggregate from `repository/multi-run.repo.ts` → `MultiAgentRun`. Columns
         follow agent-run creation order; mini-cards come from findings; conflicts from `finding-groups`.
    6. Learn: `POST /findings/:id/learn` with `schema: { params, body: LearnRequest }`. Its context is
       `findingContext` plus the agent run (`multi_run_id`), the agent name and the repo full name. Workspace mismatch
       → 404. Neither accepted nor dismissed → 422 `finding_not_triaged`. The provenance `source` is (repo_id,
       finding_id, run_id, multi_run_id, agent_id, agent_name, decision, file, start_line, end_line, title, category,
       pr, context). Then call `container.memory.learn(...)`; the wide-scope 422 comes from memory.
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, security, typescript-expert
  - **Owned paths:** `server/src/modules/reviews/**`, `server/src/platform/sse.ts`
  - **Depends-on:** T1, T2
  - **Risk:** high (concurrency, cancellation, prompt and trace security)
  - **Known gotchas:**
    - `RunBus.complete()` clears the cancel flag (`server/src/platform/sse.ts:79`), so check `isComplete` as well as
      `isCancelled` before persisting. `completeAgentRun` in the catch path must keep `cancelled`.
    - `service.ts` and `run-executor.ts` are baselined legacy files (`server/.dependency-cruiser-known-violations.json`).
      Add no new outward edge there. New logic goes to `domain/` (pure) and `repository/multi-run.repo.ts`, which
      returns domain or contract types, never `$inferSelect` (R4).
    - The roster for "did not flag" is the multi-run's agent runs, never "agents that produced findings" (reference
      cf47df3 server INSIGHTS).
    - With `noUncheckedIndexedAccess`, the union-find array walks need guarded access.
    - Seeded reviews have `run_id: null`. Use real runs in checks (client INSIGHTS 2026-11-22).
    - An existing `server/test/reviews.it.test.ts` plants `sk_live_xxx` (too short for the Stripe pattern). Redaction
      must not change its assertions.
    - Never sum around a `null` cost: unknown stays `null`, and `cost_complete` turns false (server INSIGHTS 2026-11-22).
    - Differences from reference cf47df3: it groups by line overlap only (no substance similarity), has no memory, no
      suppression, no redaction, no `cancelled` / `no_result`, and uses a separate `MultiAgentRunRequest` and a
      PR-scoped read. Follow this plan, not the reference.
  - **Acceptance:**
    - Server typecheck, unit suite and `arch:check` are green, and `pnpm --dir mcp-server test` is green (MAR-AC4).
    - `grep -rn "llm\|embed\|reviewer-core" server/src/modules/reviews/domain` finds nothing (no model call in grouping,
      estimates or suppression).
    - `grep -n "redactSecrets" server/src/platform/sse.ts server/src/modules/reviews/run-executor.ts` finds both call
      sites.
    - Named tests from the test-writer pass: `server/test/reviews-multi-agent-executor.test.ts`,
      `server/test/reviews-finding-groups.test.ts`, `server/test/reviews-estimates.test.ts`,
      `server/test/reviews-suppression.test.ts`, `server/test/reviews-trace.test.ts`, `server/test/redact.test.ts`,
      `server/test/multi-agent-run.it.test.ts` (see AC coverage).

- **T5 — Multi-Agent Review page, shared FindingCard with Learn and Reply, sidebar GLOBAL section (client)**
  - **Satisfies:** MAR-AC8, MAR-AC9 (summary line), MAR-AC10, MAR-AC11, MAR-AC12, MAR-AC13 (live UI), MAR-AC14 (View
    trace), MAR-AC15, MAR-AC17 (UI), MAR-AC18, MAR-AC19, MAR-AC23 ("≥" total), MAR-AC25 (Learn dialog), MAR-AC26
    (confirmation), MAR-AC35, MAR-AC7 (Configure run prefilled from the Agent Editor)
  - **Action:**
    1. Move `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` to
       `client/src/components/FindingCard/` and `.../_components/EvalCasePreviewModal/**` to
       `client/src/components/EvalCasePreviewModal/` with plain `mv`. Drop the `FindingCard/index.ts` barrel, fix the
       imports to `@/…` and the `vi.mock` specifiers in the moved tests, and update `FindingsPanel.tsx`, `DiffTab.tsx`
       (also pass `prId`) and `FindingsPopoverCard.tsx`.
    2. FindingCard (design `findings.jsx`):
       - Learn is always shown and enabled only on accepted or dismissed findings (tooltip "Accept or dismiss first").
         It opens `LearnDialog.tsx`, prefilled per DEC5: content "Do not flag “{title}” in {file} — dismissed on PR
         #{n}" or "Flag “{title}” in {file} — accepted on PR #{n}"; kind `learning` or `convention`; scope `repo`;
         confidence 90 %. `global` / `team` reveal the required checkbox "Apply to every repository in this
         workspace". Submit is disabled while pending, and the response reports created vs existing.
       - "Reply to author" opens `ReplyForm.tsx` (a textarea) → the existing `useCreatePrComment(prId)` with
         `{ path: f.file, line: f.end_line, side: 'RIGHT', body }`. The GitHub error is shown inline (`role="alert"`).
       - Accept, Dismiss and Turn into eval case stay as shipped.
    3. Learn data: `client/src/lib/queries/findingMutations.ts` (`learn` → `POST /findings/:id/learn`, invalidates
       `memoryQueries.all()`) and `client/src/lib/hooks/useLearnFinding.ts`.
    4. `/multi-agent` page:
       - `client/src/app/multi-agent/page.tsx` (thin) → `_components/MultiAgentView/MultiAgentView.tsx` (`'use client'`
         under `<Suspense>`). It reads `run`, `new`, `pr`, `agents`, `view` and `trace` and decides between the states:
         - no enabled agents → "No agents selected" with a "Configure run" CTA to `/agents` (MAR-AC19);
         - `new` or no runs → Configure run;
         - otherwise the results of `run`, or of the latest of `useGetMultiAgentRuns`.
       - `_components/ConfigureRun/` (`ConfigureRun.tsx`, `helpers.ts`, `styles.ts`):
         - step 1 is a PR dropdown of the active repo (`useActiveRepo`, `usePulls`) without `stale` / `closed` /
           `merged`, newest (highest number) first, shown as "#N · title";
         - step 2 is agent cards (name, description, estimate) with Select all / Clear all, greyed with "Pick a pull
           request first";
         - the estimate line comes from `helpers.ts` `estimateLine(selected, estimates)`: "≈ {max s}s · ${sum} ·
           parallel fan-out", leaving out no-history agents, or "No time/cost history yet · parallel fan-out";
         - the run button reads "Run multi-agent review (N)" / "Run 1 agent" / "Select agents" and starts with
           `syncFirst: true`, then goes to `?run=<id>`.
       - `_components/RunResults/`:
         - header: breadcrumb "Multi-Agent Review › #N"; "Configure run" with tooltip "Change PR or agents"
           (`?new=1&pr=&agents=` prefilled); "Start new review" (blank); a "Recent runs" select "{repo} #{N} · {time} ·
           {n} agents"; "{n} selected agents · parallel"; a Columns / Tabs toggle in `?view`;
         - meta row "#N title · {n} agents · parallel fan-out · {s}s total · ${cost}" (cost "—" if unknown, "≥ $x"
           with a tooltip naming the unknown-cost agents);
         - a polite live region announces status changes.
       - `_components/ColumnsView/`: one column per agent (colour from the 5-colour palette by agent creation order,
         DEC9; Cpu icon; status icon and text; "{s}s · ${c}"; score ring; mini-cards; footer "View trace" + "{n}
         findings"); min 220 px, horizontal scroll beyond 5.
       - `_components/TabsView/`: one tab per agent with score and status; a detail header (score ring, review summary,
         "View trace", "{s}s · ${c}"); full `FindingCard`s from `usePrReviews(prId)` filtered by `run_id`, with actions
         through the existing `useFindingAction`.
       - `_components/Disagreements/`: "Where agents disagree", each group "file:line" + title and one take per agent
         (severity + own title / "did not flag" / "no result"), and a "Show only conflicts" toggle (off) hiding
         `divergent === false`.
       - "View trace" sets `?trace=<runId>`, which mounts the shared `RunTraceDrawer` with `running` from the column
         status.
       - Shared helpers in `client/src/app/multi-agent/helpers.ts` and `constants.ts` (palette, poll interval).
    5. `client/src/vendor/ui/nav.ts`: add a `GLOBAL` group after SKILLS LAB with `{ key: "memory", label: "Memory",
       icon: "Database", href: "/memory" }` and `{ key: "multi-agent", label: "Multi-Agent Review", icon: "Users",
       href: "/multi-agent" }`. The keys must match `activeKeyFor` (`client/src/components/app-shell/helpers.ts:31,39`).
    6. Messages:
       - `runs.json`: rewrite the `page`, `column`, `conflicts`, `tabs`, `finding` and `viewTrace` blocks with the
         design's labels, and remove "fan-out via p-queue" and "Run all agents".
       - `prReview.json`: `finding.learn.*` and `finding.reply.*`.
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, next-best-practices, react-best-practices, typescript-expert, security
  - **Owned paths:** `client/src/app/multi-agent/**`, `client/src/components/FindingCard/**`,
    `client/src/components/EvalCasePreviewModal/**`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` (removed),
    `client/src/app/repos/[repoId]/pulls/[number]/_components/EvalCasePreviewModal/**` (removed),
    `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPopoverCard/FindingsPopoverCard.tsx`,
    `client/src/vendor/ui/nav.ts` (GLOBAL group, 2 items only), `client/src/lib/queries/findingMutations.ts`,
    `client/src/lib/hooks/useLearnFinding.ts`, `client/messages/en/runs.json`, `client/messages/en/prReview.json`
  - **Depends-on:** T3 (shared drawer, multi-run queries), T2 (`memoryQueries`)
  - **Risk:** high (largest UI; design fidelity)
  - **Known gotchas:**
    - FindingCard styles must keep per-side border longhands (`borderTopColor` …). The shorthand plus
      `borderLeftColor` brings the React warning back (client INSIGHTS 2026-11-29).
    - The finding j/k/a/d shortcuts rely on the FindingsPanel `<fieldset>` and the capture-phase global listener. Don't
      move key handling into the card (client INSIGHTS 2026-11-29).
    - A TanStack mutation started before unmount loses its per-call callbacks. Put cache work in `mutationOptions`
      (client INSIGHTS 2026-12-14).
    - Finding text is model output. Render it as plain text or through the existing `Markdown` / `DocMarkdown`, with
      no raw HTML.
    - `next/link` in vitest renders a plain `<a>`; assert its `href` and don't click it (client INSIGHTS 2026-11-29).
    - Differences from reference cf47df3: it duplicated a second FindingCard inside its route with placeholder
      Learn/Reply, used `/multi-agent-review/[id]`, had no recent-runs list and no "no_result" take. We promote the one
      card and use `/multi-agent?run=`.
  - **Acceptance:**
    - Client typecheck, lint and test are green, and the `IntlError` grep prints 0.
    - `grep -rn "pulls/\[number\]/_components/FindingCard\|_components/EvalCasePreviewModal" client/src` finds nothing.
    - `NAV` has a `GLOBAL` group with keys `memory` and `multi-agent`.
    - Named tests from the test-writer pass: `client/src/app/multi-agent/_components/ConfigureRun/ConfigureRun.test.tsx`,
      `.../ConfigureRun/helpers.test.ts`, `.../MultiAgentView/MultiAgentView.test.tsx`,
      `.../ColumnsView/ColumnsView.test.tsx`, `.../TabsView/TabsView.test.tsx`,
      `client/src/components/FindingCard/LearnDialog.test.tsx` (see AC coverage).

## AC coverage
P1 rows get a test from the single test-writer pass (DC3). P2 and P3 rows are closed by the named check, and by a test
where it is cheap (DEC19). "UI check" = the main session on web :3100 and API :3101 after the run.

| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| MAR-AC1 | P1 | integration test | T1, T4 | `server/test/multi-agent-run.it.test.ts` › "records one multi-agent run with linked agent runs and returns every id before any agent finishes" |
| MAR-AC2 | P1 | unit test · log line | T4 | `server/test/reviews-multi-agent-executor.test.ts` › "loads the diff once and starts every agent before the first finishes"; log line `review: diff loaded` once |
| MAR-AC3 | P1 | unit test | T4 | `server/test/reviews-multi-agent-executor.test.ts` › "one failing agent leaves the others done with their reviews stored" |
| MAR-AC4 | P2 | integration test · command | T4 | `pnpm --dir mcp-server test`; optional `multi-agent-run.it.test.ts` › "legacy agentId / all forms return multi_run_id null and create no multi-agent run" |
| MAR-AC5 | P2 | component test · UI check | T3 | `client/src/components/AgentPicker/AgentPicker.test.tsx` › "lists enabled agents checked with estimates and labels the button by selection" (optional); UI check vs `RunReviewDropdown` design |
| MAR-AC6 | P1 | component test · UI check | T3, T4 | `AgentPicker.test.tsx` › "confirms with exactly the checked agent ids"; UI check: live status and link on the PR page |
| MAR-AC7 | P2 | UI check | T3, T5 | UI check: dashboard row toast with Open link; Agent Editor → Configure run with agents preselected |
| MAR-AC8 | P1 | component test · UI check | T5 | `client/src/app/multi-agent/_components/ConfigureRun/ConfigureRun.test.tsx` › "greys agents until a PR is chosen and labels the run button" |
| MAR-AC9 | P1 | unit test · UI check | T4, T5, T3 | `server/test/reviews-estimates.test.ts` › "means of the last 10 done runs, unknown costs left out"; `client/src/app/multi-agent/_components/ConfigureRun/helpers.test.ts` › "max time, summed cost, no-history agents left out" |
| MAR-AC10 | P2 | component test · UI check | T5 | `ConfigureRun.test.tsx` › "starts one run of the selected agents on the chosen PR" (optional); UI check |
| MAR-AC11 | P1 | component test · UI check | T5, T4 | `client/src/app/multi-agent/_components/MultiAgentView/MultiAgentView.test.tsx` › "opens the latest run with the recent-runs list and Start new review" |
| MAR-AC12 | P2 | UI check | T5 | UI check side by side with design "Columns (results)" (DC14) |
| MAR-AC13 | P1 | integration test · UI check | T4, T5 | `multi-agent-run.it.test.ts` › "status read reflects a finished fake agent"; UI check: statuses change independently |
| MAR-AC14 | P1 | component test · UI check | T3, T5 | `client/src/app/multi-agent/_components/ColumnsView/ColumnsView.test.tsx` › "View trace opens the shared drawer for that agent run" |
| MAR-AC15 | P1 | component test · UI check | T5 | `client/src/app/multi-agent/_components/TabsView/TabsView.test.tsx` › "tab shows summary, cost and full finding cards with the five actions" |
| MAR-AC16 | P1 | unit test | T1, T4 | `server/test/reviews-finding-groups.test.ts` › "overlap / no overlap / different substance / transitive chain / deterministic / originals unchanged" |
| MAR-AC17 | P1 | unit test · UI check | T4, T5 | `reviews-finding-groups.test.ts` › "one take per agent: highest severity, did not flag, no result" |
| MAR-AC18 | P2 | component test | T5 | `client/src/app/multi-agent/_components/Disagreements/Disagreements.test.tsx` › "Show only conflicts hides unanimous groups" (optional); UI check |
| MAR-AC19 | P3 | component test | T5 | `MultiAgentView.test.tsx` › "no enabled agents shows No agents selected with a Configure run CTA" (optional); UI check |
| MAR-AC20 | P2 | component test · UI check | T3 | `RunHistory.test.tsx` › "links a multi-agent run row to its results" (optional); UI check |
| MAR-AC21 | P2 | integration test · UI check | T4, T3 | `multi-agent-run.it.test.ts` › "cancelling one of three fake agents leaves the others running and stays cancelled" (optional); UI check |
| MAR-AC22 | P1 | unit test · UI check | T1, T4, T3 | `server/test/reviews-trace.test.ts` › "trace from a fake outcome with 2 calls and 1 dropped finding"; `reviewer-core/test/run.test.ts` › "outcome lists one call per chunk with tokens, cost and ms" |
| MAR-AC23 | P2 | integration test · UI check · DC12 | T4, T3, T5 | `multi-agent-run.it.test.ts` › "totals equal stored sums; unknown cost flags cost_complete false" (optional); UI check; DC12 |
| MAR-AC24 | P1 | unit test | T1, T4, T2 | `server/test/redact.test.ts` › "replaces a planted key of each type"; `reviews-trace.test.ts` › "stored trace and published events hold no planted key"; `memory.it.test.ts` › "learned content is stored redacted" |
| MAR-AC25 | P1 | integration test · UI check | T2, T4, T5 | `server/test/memory.it.test.ts` › "Learn stores the entry with provenance; Accept or Dismiss alone stores none; a second Learn returns the existing entry" |
| MAR-AC26 | P1 | integration test · component test | T2, T4, T5 | `memory.it.test.ts` › "Learn and Edit answer 422 for global/team without confirmation"; `client/src/components/FindingCard/LearnDialog.test.tsx` › "team scope requires the confirmation tick" |
| MAR-AC27 | P1 | unit test | T1, T2, T4 | `server/test/memory-relevance.test.ts` › "other repo excluded, unrelated excluded, cap 8 / 1,500 tokens, order"; `reviewer-core/test/prompt.test.ts` › "memory block is wrapped as untrusted"; `reviews-multi-agent-executor.test.ts` › "trace memory_pulled equals the selection" |
| MAR-AC28 | P2 | component test · UI check | T3 | `TraceBody.test.tsx` › "shows Memory pulled count and the Memory block entries" (optional); UI check |
| MAR-AC29 | P1 | unit test · DC13 | T1, T2, T4 | `server/test/reviews-suppression.test.ts` › "a finding matching a learned dismissal is not stored and is listed as suppressed with the memory id"; DC13 |
| MAR-AC30 | P2 | component test · UI check | T2 | `client/src/app/memory/_components/MemoryView/MemoryView.test.tsx` › "filters by scope and kind with counts and hides stale" (optional); UI check |
| MAR-AC31 | P2 | integration test · UI check | T2 | `memory.it.test.ts` › "search returns matches best first, keyword without embedder, semantic with MockEmbedder" (optional); UI check |
| MAR-AC32 | P2 | component test · integration test | T2 | `memory.it.test.ts` › "edit updates fields and appends an edited event" (optional); UI check |
| MAR-AC33 | P1 | unit test · integration test | T1, T2 | `server/test/memory-curator.test.ts` › "duplicate / stale / conflict fixtures with provenance"; `memory.it.test.ts` › "dry run changes no row" |
| MAR-AC34 | P1 | integration test · UI check | T2 | `memory.it.test.ts` › "archive, excluded from retrieval, restore round trip; apply answers 409 after an edit" |
| MAR-AC35 | P2 | integration test · UI check | T5 | existing `server/test/pulls-comments.it.test.ts` (route unchanged); UI check: Reply posts, GitHub error inline |

Uncovered ACs: none.

## Execution brief (multi-agent only)
Run: `/run-plan docs/plans/multi-agent-review.md --with-tests --max-parallel 3` in its own Claude Code session inside
`../devdigest-review` (branch `L07-multi-agent-observability-memory`). Expected waves: `W1 T1 · W2 T2 ∥ T3 · W3 T4 ∥ T5`.

Every implementer prompt must include:
- its task block verbatim and the Owned paths of every task running at the same time (hands off);
- **isolated runtime only:** worktree `../devdigest-review`, `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_review`,
  `API_PORT=3101`, `WEB_PORT=3100`; client `NEXT_PUBLIC_API_BASE=http://localhost:3101 pnpm exec next dev -p 3100`.
  Never use ports 3000/3001 or DB `devdigest`. Export the variables in the same command (dotenv does not override
  them). Implementers start no dev servers: `tsx watch` restarts mid-request while files change (root INSIGHTS
  2026-12-06). Live checks belong to the main session between waves;
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`, `git mv` (move files with plain `mv`); `biome --write` or
  formatters on wide globs (format only owned files); lockfile edits; edits to any `INSIGHTS.md`. See root `INSIGHTS.md`,
  2026-12-06: two parallel implementers ran `git stash` in the shared checkout and hid each other's edits;
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- implementers write no tests. They only move existing tests together with the code they cover (fixing import and
  `vi.mock` paths), delete tests of deleted components, and add type-only fields to fixtures (T1);
- shared-file blocks — touch only your block:

  | Shared file | Task | Block |
  |---|---|---|
  | `server/src/vendor/shared/contracts/trace.ts` (+ client mirror) | T1 | `RunSummary.multi_run_id`, `MemoryPulled`, the new optional `RunTrace` fields; never B's CI fields |
  | `.../contracts/observability.ts` (+ mirror) | T1 | Multi-Agent and Curator blocks; never AgentStats |
  | `.../contracts/knowledge.ts` (+ mirror) | T1 | Memory block only |
  | `.../contracts/platform.ts`, `review-api.ts` (+ mirror) | T1 | `RunRequest`; `ReviewRunResponse.multi_run_id` |
  | `server/src/db/migrations/meta/_journal.json` | T1 | entry 17 only (generated) |
  | `server/src/modules/index.ts` | T2 | one import and the `memory` entry |
  | `server/src/platform/container.ts` | T2 | `memory` override and getter |
  | `server/src/platform/sse.ts` | T4 | `publish` redaction |
  | `client/src/vendor/ui/nav.ts` | T5 | `GLOBAL` group with Memory and Multi-Agent Review |
  | `client/messages/en/runs.json` | T3, then T5 | T3: `drawer`/`trace`/`stats`; T5: `page`/`column`/`conflicts`/`tabs`/`finding`/`viewTrace` |
  | `client/messages/en/prReview.json` | T3, then T5 | T3: `runReview`, run-status link; T5: `finding.learn`/`finding.reply` |
  | `INSIGHTS.md`, `server/INSIGHTS.md`, `client/INSIGHTS.md` | none | main session, append-only, once after the run |
  | Never | — | `server/src/modules/ci/**`, `agent-runner/**`, `contracts/eval-ci.ts`, GitHub port/adapter/mock files, `client/messages/en/agents.json`, root `CLAUDE.md`, `docs/retros/ledger.md` |

- each implementer ends its report with "Insight candidates:" (or "none"); the main session runs
  `engineering-insights` once after plan-verifier;
- after the parallel run the main session checks `git stash list` and `git status` before committing.

**Per-wave checks (main session, from the spec's "Merge order & verification commands", minus the integration tests):**

| Wave | Commands |
|---|---|
| W1 | `pnpm --dir server typecheck && pnpm --dir server exec vitest run --exclude '**/*.it.test.ts' && pnpm --dir server arch:check` · `npm --prefix reviewer-core run typecheck && npm --prefix reviewer-core test` · `pnpm --dir client typecheck && pnpm --dir client lint && pnpm --dir client test` · `pnpm --dir mcp-server typecheck && pnpm --dir mcp-server test` · migration applied to `devdigest_review` (T1 Acceptance) |
| W2 | server trio as W1 · client trio as W1 + `pnpm --dir client test 2>&1 \| grep -c IntlError` → 0 |
| W3 | server trio · client trio + IntlError grep · `pnpm --dir mcp-server test` |
| `--with-tests` | the same checks for each package the test-writers touched |

`arch:check` caveat: with `node_modules` symlinked from the main checkout, depcruise reports legacy npm edges as new
(root INSIGHTS 2026-11-29). Judge only edges from changed files, or run `pnpm install --frozen-lockfile` in the worktree
once before W1.

**Commits:** after each green wave the session commits one commit per task. Each commit stages that task's Owned paths
by explicit path (never `git add .`, never push), uses a conventional message that names the feature (never "lab",
"homework", "lesson", "course" or "L07"), and ends with the session's attribution trailer:
- T1 `feat(shared): multi-agent run and memory contracts with migration 0017`
- T2 `feat(memory): reviewer memory store, curator and Memory screen`
- T3 `feat(client): agent picker, shared run trace drawer and multi-agent links`
- T4 `feat(reviews): parallel multi-agent runs with finding groups, memory and redaction`
- T5 `feat(client): Multi-Agent Review page with Learn and Reply on findings`
- test-writer: `test(<package>): multi-agent review and memory acceptance tests`
- fixers: `fix(<scope>): <finding>`

**Review loop:** architecture-reviewer (sonnet) → at most 2 fix rounds with at most 2 fixer subagents per round
(disjoint paths) → plan-verifier (sonnet) → `docs/plans/multi-agent-review.verify.md`.

**For the main session after the run (not per wave):**
- `pnpm --dir server exec vitest run .it.test`
- `pnpm --dir server verify:l06`
- the spec's overlap check (`comm -12` against `../devdigest-ci`)
- the product-language greps with `$FORBIDDEN`
- `pnpm --dir evals eval:quality` only if a `.claude/` file changed
- live UI checks on :3100 / :3101: picker in 3 places, a 3-agent run with live columns, Stop run, Tabs actions, Learn →
  re-run suppression (DC13), the Memory screen and curator, and the drawer sections (DC12, DC14).

## Testing strategy
- One `test-writer` per touched package after W3 (`--with-tests`), written from the ACs and the coverage table, not
  from the implementation. P1 rows are mandatory; P2 and P3 rows get the tests marked optional only if cheap.
- server unit tests (no Docker) use fake ports and `ContainerOverrides` (`llm` = a fake that can block per model,
  `git`, `intent`, `projectContext`, `memory`):
  - `pnpm --dir server exec vitest run test/reviews-*.test.ts test/memory-*.test.ts test/redact.test.ts`;
  - integration tests on testcontainers Postgres: `pnpm --dir server exec vitest run test/multi-agent-run.it.test.ts test/memory.it.test.ts`.
- reviewer-core: `npm --prefix reviewer-core test` (prompt memory wrap, outcome `calls` / `sections`).
- client: `pnpm --dir client test` (AgentPicker, ConfigureRun + helpers, MultiAgentView, ColumnsView, TabsView,
  LearnDialog, optional others); then lint and the IntlError grep.
- mcp-server: `pnpm --dir mcp-server test` (MAR-AC4, unchanged client call).
- After plan-verifier, cheap targeted checks only:
  - `security-reviewer` (sonnet), one pass, limited to the redaction and memory-in-prompt surface:
    `server/src/platform/redact.ts`, `server/src/platform/sse.ts`, `server/src/modules/reviews/run-executor.ts`,
    `reviewer-core/src/prompt.ts`, `server/src/modules/memory/{routes,service,repository}.ts` (tenancy), and the
    client renderers of memory and finding text (`client/src/app/memory/_components/**`,
    `client/src/components/FindingCard/LearnDialog.tsx`). Only HIGH-confidence critical findings start a fix.
  - `/pr-self-review` by the owner before the PR. No full `pnpm eval`.

## Risks & mitigations
- T2, T4 and T5 are large single-agent slices, and a usage-limit cutoff leaves partial edits → resume the same agent with
  `SendMessage` and do not respawn (root INSIGHTS 2026-12-13). Check `git status` against the Owned paths before
  committing.
- W3 runs T4 (API) and T5 (UI) in parallel against an API that does not exist yet → the API surface table and the T1
  contracts are the only interface. T5 builds against the types, and live checks run after W3.
- Ten concurrent agents on one provider can hit 429 → each failure is isolated per agent (MAR-AC3), and the column shows
  the error. The ≤ 10 cap holds (DEC18).
- Redaction at `RunBus.publish` changes the logs of every module (eval runs too) → the function is idempotent and only
  replaces detected secrets. Existing tests with short fake keys (`sk_live_xxx`) stay unmatched.
- Merge with worktree B: expected conflicts in `nav.ts`, `modules/index.ts`, the migration journal, `trace.ts` and the
  INSIGHTS files (spec table). `platform/container.ts` is not in the spec's shared table → if B also adds a getter there,
  expect a small conflict and resolve it by keeping both.
- Polling the multi-run every 1.5 s while running adds read load → only while `status === 'running'`, one query
  aggregate per poll, ≤ 10 agents.
- A cancelled run whose in-flight model call finishes still spends tokens (accepted in the spec's Edge cases). Its result
  is discarded and its cost recorded as unknown.

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged (none)
- [x] Every P1 AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it
- [x] Dependencies form a DAG (no cycles): T1 → {T2, T3}; T2 → T4; {T2, T3} → T5
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths (W2: memory module and Memory screen ∥ PR-route
      client; W3: server reviews ∥ client multi-agent page); the execution brief is present
- [x] Every Acceptance is measurable
- [x] Shared-contract changes are an explicit early task that mirrors the client copy (T1)
