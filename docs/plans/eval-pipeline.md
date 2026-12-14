# Implementation Plan: Eval Pipeline — regression set for reviewer agents

| Field | Value |
|---|---|
| Status | Approved 2026-12-13 by the owner (Wave 3 runs 5 implementers in parallel). Amended 2026-12-14: Phase 3 (Q1–Q6) after the PR review, for spec EP-AC34…EP-AC47. |
| Spec | `specs/eval-pipeline.md` (Approved 2026-12-13, commit 9575843) |
| Execution mode | multi-agent — chosen by the owner (relayed by the main session) on 2026-12-13: the main session runs waves of `implementer` subagents (parallel only where Owned paths do not overlap), commits after every task, and runs typecheck + unit tests between waves |
| Author | implementation-planner agent |
| Date | 2026-12-13 |

## Overview
A new server module `server/src/modules/eval/` turns a triaged finding into an agent-owned eval case (preview first,
nothing stored), freezes the finding's file diff and PR text, and runs the agent over a frozen snapshot of its cases
and config. Each case goes once through `reviewPullRequest` (reviewer-core). Scoring is code only: rule M1, per-case
outcomes, recall, precision, citation pass rate, dataset version, deltas and comparison. Runs execute in the
background, at most 3 cases in parallel. The client adds the "Turn into eval case" action and preview on
FindingCard, an Evals tab in the AgentEditor, an agent eval page with run history and Compare, and an Eval
Dashboard in the sidebar. Phase 1 covers EP-AC1…AC24, AC28, AC29, AC31…AC33. Phase 2 (cost cap, run timeout,
compare change lists, callout) is a short section at the end.

## Feasibility notes & recommendations
- EP-AC5 ("touches no changed new-side line"): the grounding gate also keeps findings that sit only on **context**
  lines. `buildLineIndex` adds context lines (`reviewer-core/src/grounding.ts:24-37`,
  `server/src/adapters/git/diff-parser.ts:69-73`). The EP-AC5 check therefore cannot reuse `groundFindings`, as
  upstream's `frozen-input.ts` does. It needs its own "added (`+`) lines" index (T3). Consequence, and not a WHAT
  change: a triaged finding whose range touches only context lines gives an invalid draft. The preview warns about it,
  and Save stays disabled until the range is fixed, as the edge-case table says for unusable ranges.
- EP-AC2 / edge case "no usable line range": the preview must return a draft whose lines can be < 1, so
  `draft.expectation` cannot use the strict `Expectation` shape. → T1 adds `EvalExpectationDraft`, which has the same
  fields without the bounds, for the preview only. Save and edit use the strict shape.
- Contract names: the spec's shape names (`Expectation`, `Metrics`, `CaseResult`, `Callout`, …) are exported through
  one barrel (`server/src/vendor/shared/index.ts`). → T1 prefixes them all with `Eval` (`EvalExpectation`,
  `EvalMetrics`, …). The shapes are unchanged.
- EP-AC21 "409 `{ existing_case_id }`": every API error uses the envelope `{ error: { code, message, details } }`
  (`server/src/platform/errors.ts:7-17`). → the 409 carries `details.existing_case_id` (code `case_exists`).
- Security (spec Non-functional): upstream puts the frozen PR **title** in the trusted task line
  (`git show "upstream/full-functionality:server/src/modules/eval/executor.ts"`, `task:` line). The spec treats PR
  text as untrusted, so T6 puts title and description inside the untrusted `pr-description` block
  (`reviewer-core/src/prompt.ts:255`). The task line stays a fixed, trusted constant.
- Metrics vs storage caps: `EvalCaseResult` stores ≤ 50 kept and ≤ 50 dropped findings, but metrics need the
  uncapped counts. → metrics are computed in memory from the full engine outcome before capping. Stored findings
  are sorted with matching ones first, so `last_result.matches` stays exact up to 50 matches.
- EP-AC27 (Phase 2): the `EvalRunComparison` contract has no optional fields. Phase 1 therefore already computes
  `dataset_diff`, `transitions` and `config_diff` (pure set differences). Phase 2 adds their unit tests and the
  Compare view's change lists. EP-AC30 (Phase 2): `EvalRunList.callout` is always `null` in Phase 1.
- EP-AC26 is Phase 2. Until it lands, a run left `running` by an API restart (`tsx watch` restarts on every server
  edit) blocks new runs of that agent with 409. Live runs happen only when no wave is editing `server/src/**` (root
  INSIGHTS 2026-12-06). In dev, a stuck row can be closed with one SQL `UPDATE` by the main session.
- Non-functional Rate (429): the global and per-route rate limits are off when `NODE_ENV=test`
  (`server/src/app.ts:107-111`). The 429 test builds its app with `NODE_ENV=development` (T7).
- Rec (cheaper HOW, accepted as default): the run history and Compare live only on the agent eval page
  `/eval/agents/[agentId]` (mockup 3). The Evals tab (mockup 5) links to it ("View full dashboard →"). This avoids
  two copies of the table.

## HOW decisions
- Module shape, in rings: `constants.ts` + `domain/*` (pure), `ports.ts`, `application/{case-service,report-service,run-service,executor}.ts`,
  `repository.ts` + `mapper.ts` + `infrastructure/{diff-source,agent-source}.ts`, `wiring.ts`, `routes.ts`. There is no
  `index.ts`, because no other module imports eval. Rejected: upstream's single 1 515-line `service.ts`, which is
  pre-onion and mixes skill evals in. (default)
- Three application services: `EvalCaseService` (preview and case CRUD), `EvalReportService` (every read about
  runs: list, detail, compare, dashboard, all with 0 LLM calls) and `EvalRunService` (start + background execution).
  The split lets two implementers work in parallel, and it keeps EP-AC14 obvious. (default)
- Ports are frozen early (T1) with in-memory fakes (`server/test/helpers/eval-fakes.ts`). The two service tasks and
  the infrastructure task then run in parallel. (default)
- The domain declares its own structural input types (`domain/types.ts`, field names copied from the spec's
  Contracts block). Its functions are generic over the caller's finding and expectation types. The domain can
  therefore be written in Wave 1, next to the contracts. (default)
- DB: the reserved `eval_cases` / `eval_runs` (0 rows, verified by the owner) are **dropped and re-created by two
  generated migrations** (0014 drops, 0015 creates). Rejected: one diff with column renames, because `drizzle-kit
  generate` then asks interactive "created or renamed?" questions that a non-TTY implementer cannot answer. (default)
- Per-case results are a `jsonb` array on the run row. They are appended with one SQL statement
  (`results = results || $1::jsonb, progress_done = progress_done + 1`), which is safe for the 3 concurrent workers.
  Rejected: a separate results table (more joins for the same ≤ 50 rows). (default)
- A partial unique index `(agent_id) WHERE status = 'running'` enforces "1 running run per agent", race-safe → 409.
  (default)
- Snapshot: execution uses an **in-memory** snapshot that holds the frozen inputs and the skill bodies. The run row
  stores `EvalConfigSnapshot` (skills with id, name and version, no bodies) and the case refs (id, name,
  expectation, input fingerprint). Rejected: storing skill bodies and diffs on the run; A8 needs versions only, and
  diffs stay on the cases. (default)
- Background execution goes through a `background(task)` port dep. Wiring makes it fire-and-forget with a logged
  catch; tests collect the promises and await them, with no sleeps. (default)
- The model input per case is built only from `systemPrompt`, the enabled skill blocks (formatted as in
  `server/src/modules/reviews/run-executor.ts:225-232`), the frozen diff, and
  `prDescription = "Title: <title>\n\n<description>"` plus a fixed trusted `EVAL_TASK_LINE`. No repo map, callers,
  specs, memory, intent or sessionId (EP-AC10). (default)
- Per-case timeout is 150 s (`CASE_TIMEOUT_MS`) → `timeout`. Errors are classified as in
  `server/src/modules/onboarding/service.ts:26-36`: `ZodError`, `ExternalServiceError` with `details.raw`, or a
  /schema validation/ message → `invalid_output`; otherwise `provider_error`. The logic is copied, not imported
  (R8). (default)
- Expectation **shape** is validated at the route edge by Zod (R6, 422 `validation_error` with the issue path).
  The **semantic** checks (file in the case's files, `end ≥ start`, touches an added line) run in the domain
  validator and return 422 `invalid_expectation` with `details.field`. (default)
- Run cost = the sum of the case costs when every executed (non-errored) case has a known cost, else `null`.
  Errored cases do not count (server INSIGHTS 2026-11-22: null means unknown, never 0). (default)
- Deltas are `round(head·100) − round(base·100)`, so they match the integer percentages on screen. (default)
- Contracts: a new `contracts/eval.ts` holds every eval shape. The superseded reserved shapes are deleted:
  `EvalPerTrace`, `EvalRun`, `EvalOwnerKind` and the old `EvalCase` in `knowledge.ts:108-143`, and `EvalCaseInput`,
  `EvalRunRecord`, `EvalRunResult`, the old `EvalTrendPoint` and the old `EvalDashboard` in `eval-ci.ts:15-91`. This
  feature is the milestone they were reserved for, and the spec (A14) says they are replaced. `PluginEvalCase` in
  `productionize.ts` is untouched. (default)
- Client: `client/messages/en/eval.json` has a **single owner** (T8), which writes the full key set for every
  Phase 1 surface. UI tasks read it and report any missing key instead of editing the file. Rejected: four parallel
  editors on one JSON file. (default)
- Client polling: the runs and dashboard queries poll every 2 s while any listed run is `running` (EP-AC31). The
  cases query key includes the latest finished run id, so case outcomes refresh by themselves when a run finishes.
  There is no effect and no hand-typed key. (default)
- Seed: the curated cases use fixed UUIDs and `onConflictDoNothing()`, so the seed stays idempotent. They attach to
  the agent named "Security Reviewer" in the default workspace. (default)

## Affected modules & contracts
- `server/src/modules/eval/**` — new module (domain, ports, three services, executor, stores, sources, wiring, routes).
- `server/src/modules/index.ts` — append one import line and one registry entry.
- `server/src/db/schema/eval.ts` (+ a temporary edit of `schema.ts`), new migrations `0014_*`/`0015_*`.
- `server/src/db/seed-eval-fixtures.ts` (new), `server/src/db/seed.ts` (append the curated-case block).
- `server/package.json` — `verify:l06` script.
- `client/src/lib/queries/eval{Queries,Mutations}.ts`, 9 hooks in `client/src/lib/hooks/`, `client/src/lib/evalFormat.ts`.
- `client/src/components/{EvalMetricTiles,ExpectationJsonField,FrozenInputTabs}/` — shared by unrelated routes.
- `client/src/app/repos/[repoId]/pulls/[number]/_components/{FindingCard,EvalCasePreviewModal}/`.
- `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts,_components/EvalsTab/}`.
- `client/src/app/eval/**` (dashboard + agent eval page), `client/src/vendor/ui/nav.ts`, `client/messages/en/eval.json`.
- Contracts: NEW `contracts/eval.ts` (all `Eval*` shapes below). CHANGED `knowledge.ts` and `eval-ci.ts` (reserved
  eval shapes removed) and `index.ts` (one `export *` line). All four are mirrored byte for byte to
  `client/src/vendor/shared/`. reviewer-core is consumed as is (no edits).

## Architecture changes
- Domain (`constants.ts`, `domain/*.ts`): M1 matching, case outcome, metrics, deltas, run status and cost, dataset
  version and input fingerprint (`node:crypto` SHA-256), added-line index, expectation validator, frozen-fragment
  builder, case-name slug, prompt line diff, run comparison. Imports: none outside the module, except `node:crypto`.
- Ports (`ports.ts`): store, source and dependency interfaces (code block in T1). They import only `@devdigest/shared` types.
- Application (`application/*.ts`): the three services and the executor. They import domain, ports,
  `@devdigest/reviewer-core` (`reviewPullRequest`), `platform/errors.ts` and `platform/prompt-log.ts`.
- Infrastructure (`repository.ts`, `mapper.ts`, `infrastructure/*.ts`): Drizzle over `eval_cases`, `eval_runs`,
  `findings`, `reviews`, `pull_requests`, `repos` and `pr_files`. Structural wrappers over `c.git.diff` and
  `c.agentsRepo` (R8). They return contract or port types only (R4).
- Wiring (`wiring.ts`): `createEvalServices(c)` builds the three services. It passes `parseUnifiedDiff` (adapter)
  as `parseDiff`, `c.llm` as `getLlm`, and `background` as fire-and-forget.
- Driving (`routes.ts`): 11 thin routes with Zod params, body and response schemas.
- Client: thin server `page.tsx` files; `'use client'` at the view entries; data through `evalQueries`,
  `evalMutations` and one hook per file.

```mermaid
flowchart LR
  subgraph client [client]
    FC[FindingCard → EvalCasePreviewModal] --> H[hooks → evalQueries / evalMutations]
    ET[AgentEditor → EvalsTab] --> H
    AP[/eval/agents/:id → history + Compare/] --> H
    DB[/eval → dashboard/] --> H
  end
  H -->|HTTP| R[eval/routes.ts]
  R --> CS[EvalCaseService]
  R --> RS[EvalReportService]
  R --> XS[EvalRunService]
  CS --> D[domain: matching · metrics · dataset · expectation · fragment · comparison]
  RS --> D
  XS --> D
  XS --> EX[executor → reviewPullRequest]
  EX -->|getLlm| LLM[(LLM provider)]
  CS -->|ports| ST[(eval_cases · eval_runs · findings · reviews · pull_requests · pr_files)]
  RS -->|ports| ST
  XS -->|ports| ST
  CS -->|EvalDiffSource| GIT[c.git.diff → else pr_files.patch]
```

## Wave schedule

Waves run in order. The tasks in a wave run in parallel; their Owned paths are disjoint. After each task the main
session commits that task's Owned paths only, staging explicit paths and never `git add .`. After each wave it runs
the **wave gate** (see Testing strategy).

| Wave | Parallel tasks | Est. wall clock | Main session after the wave |
|---|---|---|---|
| W1 | T1 ∥ T2 ∥ T3 | ≈ 35 min | gate; `touch client/next.config.mjs` if `next dev` runs; **V0** migrate + seed the dev DB |
| W2 | T4 ∥ T5 ∥ T6 ∥ T8 | ≈ 40 min | gate |
| W3 | T7 ∥ T9 ∥ T10 ∥ T11 ∥ T12 | ≈ 40 min | gate; **V1** `pnpm verify:l06` |
| — | (no implementer) | ≈ 30 min | **V2** live Sensitivity run, UI checks, D1 screenshot; then the final gates |

Critical path: W1 → W2 → W3 ≈ 2 h for implementation plus ≈ 15–20 min of gates, which fits the 2.5 h budget.
**If the main session caps concurrency at 4**, move T12 (the smallest, ≈ 25 min, client only) to a W4 that runs
while V2 starts. The server is not edited in W4, so live runs are safe.

Dependency DAG: T1, T2, T3 → (T4: T1, T2, T3) · (T5: T1, T2, T3) · (T6: T1, T2, T3) · (T8: T1) → (T7: T4, T5, T6) ·
(T9, T10, T11, T12: T8).

## Phased tasks — Phase 1

### Wave 1 — Contracts, schema, pure domain   (runs: parallel: T1 ∥ T2 ∥ T3)

- **T1 — Eval contracts (both copies), module ports, in-memory fakes**
  - **Satisfies:** EP-AC19 · support (every later task needs the shapes and ports)
  - **Action:**
    1. Create `server/src/vendor/shared/contracts/eval.ts`. It imports `Severity` and `FindingCategory` from
       `./findings.js`, and `Provider` and `ReviewStrategy` from `./knowledge.js`. Shapes (spec name in brackets):
       - `EvalExpectationType` = enum `must_find | must_not_flag`.
       - `EvalExpectationDraft` = `{ type, file: string ≤ 500, start_line: int, end_line: int, severity: Severity | null, category: FindingCategory | null, title: string ≤ 200 | null }`. Used by the preview only.
       - `EvalExpectation` [Expectation] = the same fields with `file 1..500`, `start_line ≥ 1`, `end_line ≥ 1`, plus a `superRefine` that adds an issue on path `['end_line']` when `end_line < start_line`.
       - `EvalFrozenInput` [FrozenInput] = `{ diff: string 1..65 536, files: string(1..500)[] of length 1, pr: { title: string ≤ 300, description: string ≤ 4 000 } }`.
       - `EvalCaseSource` [CaseSource] = `{ finding_id, review_id, pr_id, repo: string ("owner/name"), pr_number: int ≥ 1, decision: 'accepted' | 'dismissed' }`.
       - `EvalCaseStatus` = enum `passed | failed | errored`.
       - `EvalErrorReason` = enum `provider_error | timeout | invalid_output | budget_exceeded | run_timeout`.
       - `EvalCaseSummary` = `{ id, agent_id, name: 1..80, expectation: EvalExpectation, source: EvalCaseSource | null, notes: ≤ 2 000 | null, created_at, updated_at, last_result: { run_id, status: EvalCaseStatus, matches: int ≥ 0, findings: int ≥ 0 } | null }`.
       - `EvalCase` = `EvalCaseSummary.extend({ input: EvalFrozenInput })`.
       - `EvalCasePreview` = `{ agent: { id, name }, draft: { name, expectation: EvalExpectationDraft, input: EvalFrozenInput, source: EvalCaseSource }, needs_confirmation: boolean, existing_case_id: string | null, warnings: string[] }`.
       - `EvalCaseCreate` = `{ name 1..80, expectation: EvalExpectation, notes?: string ≤ 2 000 | null, confirm_must_not_flag?: boolean }`.
       - `EvalCasePatch` = `{ name?, expectation?, notes? }`, with a refine that at least one key is present.
       - `EvalConfigSnapshot` [ConfigSnapshot] = `{ agent_version: int ≥ 1, provider: Provider, model, system_prompt, strategy: ReviewStrategy, skills: { id, name, version: int }[] }`.
       - `EvalMetrics` [Metrics] = `{ recall, precision, citation_pass_rate: number 0..1 | null, passed, scored, errored, must_find_total, must_not_flag_total, findings_kept, invalid_citations: int ≥ 0 }`.
       - `EvalCaseResult` [CaseResult] = `{ case_id, case_name, expectation: EvalExpectation, status: EvalCaseStatus, error: EvalErrorReason | null, findings: { file, start_line, end_line, severity: Severity, category: FindingCategory, title, matches: boolean }[] ≤ 50, dropped: { file, start_line, end_line, reason }[] ≤ 50, tokens_in, tokens_out: int ≥ 0, cost_usd: number | null, duration_ms: int ≥ 0 }`.
       - `EvalRunStatus` = enum `running | completed | failed`.
       - `EvalRunSummary` = `{ id, agent_id, agent_name, status, error: string | null, started_at, finished_at: string | null, progress: { done, total }, agent_version: int, provider: Provider, model, dataset: { version: /^[0-9a-f]{64}$/, short: /^[0-9a-f]{8}$/, cases: int }, metrics: EvalMetrics | null, cost_usd: number | null, tokens_in, tokens_out: int, duration_ms: int | null }`.
       - `EvalRunDetail` = `EvalRunSummary.extend({ config: EvalConfigSnapshot, results: EvalCaseResult[] })`. It never includes diffs.
       - `EvalCallout` = `{ metric: 'recall' | 'precision' | 'citation_pass_rate', delta_pts: number, base_version, head_version: int, transitions: { case_name, from, to: EvalCaseStatus }[] ≤ 5 }`.
       - `EvalRunList` = `{ runs: EvalRunSummary[] ≤ 50, callout: EvalCallout | null }`.
       - `EvalRunComparison` = `{ base, head: EvalRunSummary, delta: { recall, precision, citation_pass_rate: number | null, cost_usd: number | null, duration_ms: int | null }, same_dataset: boolean, dataset_diff: { added, removed, changed: string[] }, transitions: { case_id, case_name, base, head: EvalCaseStatus }[], config_diff: { provider, model, strategy: [string, string] | null, skills: { added, removed: string[], version_changed: { name, base, head: int }[] }, system_prompt: { op: 'equal' | 'add' | 'remove', text }[] } }`.
       - `EvalTrendPoint` = `{ run_id, started_at, recall, precision, citation_pass_rate: number | null }`.
       - `EvalDashboard` = `{ agents: { id, name, model, enabled, cases: int, latest: EvalRunSummary | null, trend: EvalTrendPoint[] ≤ 10 }[], recent_runs: EvalRunSummary[] ≤ 20 }`.

       Each schema exports `z.infer` types and a one-line JSDoc naming its endpoint.
    2. Delete the reserved eval shapes from `knowledge.ts:108-143` and `eval-ci.ts:15-91`. Drop `EvalRun` and
       `EvalOwnerKind` from `eval-ci.ts`'s import line, and update both header comments.
    3. In `server/src/vendor/shared/index.ts`, append `export * from './contracts/eval.js';` and fix the doc
       comment at line 7.
    4. Copy the four files byte for byte to `client/src/vendor/shared/` (as `.claude/commands/sync-shared.md` describes).
    5. In `server/test/contracts.test.ts`, drop `EvalRun` from the import and replace the `EvalRun.parse` block
       (lines 177-188) with an `EvalMetrics.parse` of an equivalent object. Rename the test to
       "Conformance / Onboarding / EvalMetrics / MemoryItem".
    6. Write `server/src/modules/eval/ports.ts` exactly as in the block below. Add JSDoc, and nothing else.
    7. Write `server/test/helpers/eval-fakes.ts`: in-memory `FakeCaseStore`, `FakeRunStore`, `FakeAgentSource`,
       `FakeFindingSource`, `FakeDiffSource` that implement the ports, all workspace-scoped. `FakeRunStore.insertRunning`
       returns `null` while a run of that agent is `running`. Add `SpyLlm implements LLMProvider`: it records every
       `completeStructured` request (`calls`, `messages`) and answers through an injected
       `(req) => Review | Error` callback; `costUsd` and tokens are configurable. Add a
       `collectBackground()` helper: `{ background, flush(): Promise<void> }`.
  ```ts
  // server/src/modules/eval/ports.ts — ports ring. Imports @devdigest/shared types only (never ./domain/*).
  import type {
    EvalCase, EvalCaseResult, EvalCaseSource, EvalCaseSummary, EvalConfigSnapshot, EvalExpectation,
    EvalFrozenInput, EvalMetrics, EvalRunSummary, FindingCategory, LLMProvider, Provider, ReviewStrategy,
    Severity, UnifiedDiff,
  } from '@devdigest/shared';

  export interface EvalFinding {
    id: string; file: string; startLine: number; endLine: number;
    severity: Severity; category: FindingCategory; title: string;
    decision: 'accepted' | 'dismissed' | null;          // accepted_at / dismissed_at (mutually exclusive)
    reviewId: string; agentId: string | null;            // reviews.agent_id
    pr: { id: string; number: number; title: string; body: string | null; base: string; headSha: string };
    repo: { id: string; owner: string; name: string };
  }
  export interface EvalAgentSummary { id: string; name: string; model: string; enabled: boolean }
  export interface EvalAgentConfig extends EvalAgentSummary {
    version: number; provider: Provider; systemPrompt: string; strategy: ReviewStrategy;
    /** Enabled skills only, agent order. Bodies stay in memory; never stored on a run. */
    skills: { id: string; name: string; version: number; type: string; body: string }[];
  }
  /** A case as frozen into a run (in memory). */
  export interface SnapshotCase { id: string; name: string; expectation: EvalExpectation; input: EvalFrozenInput }
  /** The persisted part of a run's case snapshot. */
  export interface RunCaseRef { id: string; name: string; expectation: EvalExpectation; fingerprint: string }
  export interface NewEvalCase {
    workspaceId: string; agentId: string; name: string; expectation: EvalExpectation; input: EvalFrozenInput;
    notes: string | null; source: EvalCaseSource | null; sourceFindingId: string | null; now: Date;
  }
  export interface EvalCasePatchValues { name?: string; expectation?: EvalExpectation; notes?: string | null }
  export interface EvalCaseStore {
    countByAgent(workspaceId: string, agentId: string): Promise<number>;
    findIdBySource(workspaceId: string, agentId: string, findingId: string): Promise<string | null>;
    /** `{ conflictCaseId }` when (agent_id, source_finding_id) already exists. */
    insert(values: NewEvalCase): Promise<EvalCase | { conflictCaseId: string }>;
    /** created_at ascending; last_result is null here (the service fills it). */
    list(workspaceId: string, agentId: string): Promise<EvalCaseSummary[]>;
    get(workspaceId: string, agentId: string, caseId: string): Promise<EvalCase | null>;
    update(workspaceId: string, agentId: string, caseId: string, patch: EvalCasePatchValues, now: Date): Promise<EvalCase | null>;
    remove(workspaceId: string, agentId: string, caseId: string): Promise<boolean>;
    /** Every case of the agent with its frozen input, sorted by id. */
    snapshot(workspaceId: string, agentId: string): Promise<SnapshotCase[]>;
  }
  export interface NewEvalRun {
    workspaceId: string; agentId: string; agentName: string; startedAt: Date;
    config: EvalConfigSnapshot; datasetVersion: string; cases: RunCaseRef[];
  }
  export interface EvalRunFinish {
    status: 'completed' | 'failed'; error: string | null; finishedAt: Date; metrics: EvalMetrics | null;
    costUsd: number | null; tokensIn: number; tokensOut: number; durationMs: number;
  }
  export interface StoredEvalRun { summary: EvalRunSummary; config: EvalConfigSnapshot; cases: RunCaseRef[]; results: EvalCaseResult[] }
  export interface EvalRunStore {
    /** null when the agent already has a `running` run (partial unique index). */
    insertRunning(values: NewEvalRun): Promise<EvalRunSummary | null>;
    hasRunning(workspaceId: string, agentId: string): Promise<boolean>;
    /** One statement: append the result and progress.done + 1 (safe for 3 concurrent writers). */
    appendResult(runId: string, result: EvalCaseResult): Promise<void>;
    finish(runId: string, values: EvalRunFinish): Promise<void>;
    /** Newest first. */
    list(workspaceId: string, agentId: string, limit: number): Promise<EvalRunSummary[]>;
    get(workspaceId: string, agentId: string, runId: string): Promise<StoredEvalRun | null>;
    latestFinished(workspaceId: string, agentId: string): Promise<StoredEvalRun | null>;
    /** All agents, newest first. */
    recent(workspaceId: string, limit: number): Promise<EvalRunSummary[]>;
  }
  export interface EvalAgentSource {
    get(workspaceId: string, agentId: string): Promise<EvalAgentSummary | null>;
    getConfig(workspaceId: string, agentId: string): Promise<EvalAgentConfig | null>;
    list(workspaceId: string): Promise<EvalAgentSummary[]>;
  }
  export interface EvalFindingSource { get(workspaceId: string, findingId: string): Promise<EvalFinding | null> }
  /** Unified diff of the finding's file only (with diff --git/---/+++ headers), or null when DevDigest has none. */
  export interface EvalDiffSource { fileDiff(finding: EvalFinding): Promise<string | null> }
  export interface EvalCallContext {
    correlationId: string;
    logger?: { info(obj: Record<string, unknown>, msg: string): void; warn?(obj: Record<string, unknown>, msg: string): void };
  }
  export interface EvalCaseServiceDeps {
    cases: EvalCaseStore; runs: Pick<EvalRunStore, 'latestFinished'>; agents: EvalAgentSource;
    findings: EvalFindingSource; diffs: EvalDiffSource; now: () => Date;
  }
  export interface EvalReportServiceDeps { cases: Pick<EvalCaseStore, 'countByAgent'>; runs: EvalRunStore; agents: EvalAgentSource }
  export interface EvalRunServiceDeps {
    cases: Pick<EvalCaseStore, 'snapshot'>; runs: EvalRunStore; agents: EvalAgentSource;
    /** Throws ConfigError when the provider has no key. */
    getLlm: (provider: Provider) => Promise<LLMProvider>;
    parseDiff: (raw: string) => UnifiedDiff;
    now: () => Date;
    /** Wiring: fire-and-forget with a logged catch. Tests: collect and await. */
    background: (task: () => Promise<void>) => void;
    verbose: boolean;                                    // AppConfig.promptLogVerbose
  }
  ```
  - **Module:** server (+ client mirror) · **Type:** core
  - **Skills to use:** zod, typescript-expert, onion-architecture (R7, R10)
  - **Owned paths:** `server/src/vendor/shared/contracts/eval.ts`, `server/src/vendor/shared/contracts/knowledge.ts`, `server/src/vendor/shared/contracts/eval-ci.ts`, `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/shared/contracts/knowledge.ts`, `client/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/index.ts`, `server/src/modules/eval/ports.ts`, `server/test/contracts.test.ts`, `server/test/eval-contract.test.ts`, `server/test/helpers/eval-fakes.ts`
  - **Depends-on:** none
  - **Risk:** medium (three Wave 2 tasks code against these ports; the ports freeze at the end of W1)
  - **Known gotchas:**
    - `vendor/shared` stays portable: no server imports (R10).
    - `ports.ts` must not import `./domain/*`, which T3 writes at the same time.
    - After any `vendor/shared` change, run the server unit suite, not only the typechecks (root INSIGHTS 2026-12-06).
    - The client `pnpm typecheck` runs `next typegen` and includes test files (client INSIGHTS 2026-11-29).
    - reviewer-core needs `npm ci` before its typecheck.
    - Do not touch `productionize.ts`.
    - If `next dev :3000` answers 500 "Can't resolve './contracts/…'" afterwards, the main session runs
      `touch client/next.config.mjs` (client INSIGHTS 2026-12-06).
    - Do not port upstream's eval contracts: the spec's shapes differ, and the spec wins.
  - **Acceptance:**
    - `for f in contracts/eval.ts contracts/eval-ci.ts contracts/knowledge.ts index.ts; do diff "server/src/vendor/shared/$f" "client/src/vendor/shared/$f"; done` prints nothing.
    - `cd server && pnpm typecheck && pnpm arch:check`, `cd client && pnpm typecheck` and `cd reviewer-core && npm run typecheck` all pass.
    - `cd server && pnpm exec vitest run test/eval-contract.test.ts test/contracts.test.ts` passes with these tests:
      - "server and client copies of contracts/eval.ts, eval-ci.ts, knowledge.ts and index.ts are byte-identical (EP-AC19)"
      - "EvalExpectation rejects end_line < start_line, start_line 0, a 501-char file and a 201-char title, naming the field"
      - "EvalCaseCreate accepts name 1..80 and notes ≤ 2 000 and rejects 81 / 2 001"
      - "a maximal EvalRunDetail (50 cases × 50 kept + 50 dropped findings) parses and serializes under 512 KB"
      - "EvalRunSummary requires a 64-hex dataset version and an 8-hex short version"
    - `grep -rn "EvalRun\b\|EvalOwnerKind\|EvalPerTrace" server/src client/src` prints nothing.

- **T2 — Reshape eval tables (two generated migrations), curated Security Reviewer set, idempotent seed**
  - **Satisfies:** EP-AC6 · support (EP-AC3, EP-AC11, EP-AC21 and EP-AC24 rely on these tables and indexes)
  - **Action:**
    1. Pre-check: on the untouched tree, `cd server && pnpm db:generate` must say there are no schema changes.
       If it generates anything, stop and report.
    2. **Step A:** delete the `evalCases` and `evalRuns` definitions from `server/src/db/schema/eval.ts`, and their
       import and entries in `server/src/db/schema.ts:37,74-75`. Run `pnpm db:generate` → `0014_*.sql` must contain
       only the two `DROP TABLE` statements (and their FKs).
    3. **Step B:** add the new definitions under the same export names, and restore the `schema.ts` import and
       entries. Run `pnpm db:generate` → `0015_*.sql` creates both tables:
       - `eval_cases`: `id uuid pk default random`; `workspace_id uuid not null → workspaces cascade`;
         `agent_id uuid not null` (no FK: cases outlive a deleted agent, spec Q5); `name text not null`;
         `expectation jsonb not null`; `input jsonb not null`; `source jsonb`; `source_finding_id uuid` (no FK, so the
         case outlives its finding, review and PR: EP-AC3); `notes text`; `created_at` and `updated_at`
         `timestamptz not null default now()`. Unique index `eval_cases_agent_source_uq (agent_id, source_finding_id)`
         (NULLs stay distinct for curated cases). Index `eval_cases_ws_agent_idx (workspace_id, agent_id)`.
       - `eval_runs`: `id`; `workspace_id → workspaces cascade`; `agent_id uuid not null` (no FK);
         `agent_name text not null`; `status text not null default 'running'` with enum `running|completed|failed`;
         `error text`; `started_at timestamptz not null default now()`; `finished_at timestamptz`;
         `progress_done int not null default 0`; `progress_total int not null`; `agent_version int not null`;
         `provider text not null`; `model text not null`; `dataset_version text not null`; `config jsonb not null`;
         `cases jsonb not null`; `results jsonb not null default '[]'`; `metrics jsonb`; `cost_usd double precision`;
         `tokens_in int not null default 0`; `tokens_out int not null default 0`; `duration_ms int`.
         Index `eval_runs_ws_agent_started_idx (workspace_id, agent_id, started_at desc)`. Partial unique index
         `eval_runs_one_running_uq (agent_id) WHERE status = 'running'`.
    4. Run `pnpm db:generate` once more → no schema changes.
    5. `server/src/db/seed-eval-fixtures.ts` exports `SECURITY_EVAL_FIXTURES` with 8 cases and fixed UUIDs
       (`00000000-0000-4000-8000-0000000000e1` … `…e8`). Each case has `name`, `notes`,
       `expectation { type, file, start_line, end_line, severity, category, title }` and
       `input { diff, files: [file], pr: { title, description } }`. Each diff is one file with
       `diff --git a/<p> b/<p>`, `--- a/<p>`, `+++ b/<p>` and a hunk.
       - 4 × `must_find` with a planted defect on added lines: SQL built by string concatenation from a request
         value; a hard-coded live-looking API secret; an outbound fetch of a user-supplied URL without an allowlist;
         a file path joined from a query parameter.
       - 4 × `must_not_flag` on benign added lines: a parameterised query; a secret read from `process.env` with a
         presence check; a pure date-formatting helper; a zod-validated input with an allowlisted redirect.

       Every expectation range must cover ≥ 1 added (`+`) line. Count from the hunk header's new start. The
       fixture's types are declared locally with contract field names; do not import `@devdigest/shared` (T1 is
       writing it in parallel).
    6. In `seed.ts`, after the agents block: find the agent named `Security Reviewer` in the workspace (skip with a
       `console.warn` if it is absent), then insert the fixtures with `agentId` = its id, `source = null`,
       `sourceFindingId = null` and `.onConflictDoNothing()` on `id`.
    7. Write `server/test/eval-seed.it.test.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** drizzle-orm-patterns, postgresql-table-design, onion-architecture (R4), security (fixture realism)
  - **Owned paths:** `server/src/db/schema/eval.ts`, `server/src/db/schema.ts` (temporary edit in Step A, restored in Step B), `server/src/db/migrations/0014_*.sql`, `server/src/db/migrations/0015_*.sql`, `server/src/db/migrations/meta/0014_snapshot.json`, `server/src/db/migrations/meta/0015_snapshot.json`, `server/src/db/migrations/meta/_journal.json` (generated append), `server/src/db/seed-eval-fixtures.ts`, `server/src/db/seed.ts`, `server/test/eval-seed.it.test.ts`
  - **Depends-on:** none
  - **Risk:** medium
  - **Known gotchas:**
    - Never edit `0000`–`0013` or their snapshots, and never hand-renumber. Migration numbers are per branch: if
      main gains a `0014` first, the second branch to merge deletes its generated files and regenerates
      (server INSIGHTS 2026-11-29).
    - Schema files must not import `@devdigest/shared`, because drizzle-kit loads them outside the TS path aliases
      (`server/src/db/schema/reviews.ts:56-57`). Use local `$type<…>()`.
    - Partial unique index: `uniqueIndex('eval_runs_one_running_uq').on(t.agentId).where(sql\`${t.status} = 'running'\`)`.
    - Do **not** run `pnpm db:migrate` or `db:seed` against the shared dev DB; the main session does that (V0).
    - Fixture PR descriptions are neutral feature descriptions that never name the planted defect. Code comments in
      the diffs give no hint either ("TODO: unsafe" is forbidden), because the PR body and the diff reach the prompt
      (root INSIGHTS 2026-11-22).
    - A test that imports `test/helpers/pg.ts` must be named `*.it.test.ts`.
  - **Acceptance:**
    - `ls server/src/db/migrations/*.sql | wc -l` prints 16.
    - `git diff --stat -- server/src/db/migrations` lists only new files plus `meta/_journal.json`.
    - `grep -c "DROP TABLE" server/src/db/migrations/0014_*.sql` prints 2.
    - `grep -c "CREATE TABLE" server/src/db/migrations/0015_*.sql` prints 2.
    - A third `pnpm db:generate` reports no changes.
    - `cd server && pnpm typecheck` passes.
    - `cd server && pnpm exec vitest run test/eval-seed.it.test.ts` passes with Docker (skips without it), with the test
      "seed twice keeps exactly 8 curated Security Reviewer cases, 4 must_find and 4 must_not_flag (EP-AC6)".

- **T3 — Pure domain: matching, metrics, dataset version, expectation validator, fragment, comparison**
  - **Satisfies:** EP-AC5 (validator), EP-AC12, EP-AC13, EP-AC14 (scoring is pure code), EP-AC17 (prompt diff, deltas) · support (EP-AC2 and EP-AC22 fragment, EP-AC8 and EP-AC11 dataset version, EP-AC27 diffs)
  - **Action:** No import from `@devdigest/shared` or `ports.ts`. Field names come verbatim from the spec's Contracts block.
    - `constants.ts`: `FRAGMENT_MAX_CHARS 65_536`, `PR_TITLE_MAX 300`, `PR_DESCRIPTION_MAX 4_000`,
      `CASE_NAME_MAX 80`, `MAX_CASES_PER_AGENT 50`, `MAX_STORED_FINDINGS 50`, `MAX_STORED_DROPPED 50`,
      `RUN_HISTORY_LIMIT 50`, `DASHBOARD_RECENT_RUNS 20`, `DASHBOARD_TREND_POINTS 10`, `RUN_CONCURRENCY 3`,
      `CASE_TIMEOUT_MS 150_000`, and an `EVAL_TASK_LINE` (trusted, fixed: "Review this change. Report only distinct,
      defensible findings, each citing an exact file and line range in the diff; zero findings is valid."). Also
      `RUN_COST_CAP_USD 1` and `RUN_TIMEOUT_MS 900_000`, used from Phase 2 on.
    - `domain/types.ts`: `ExpectationLike`, `FrozenInputLike`, `FindingLike { file, start_line, end_line, severity: string, category: string, title }`,
      `CaseStatus`, `ErrorReason`, `CaseCounts { type, status, matched, kept, dropped }`, `MetricsLike` (the `EvalMetrics` fields).
    - `domain/matching.ts`:
      - `matches(f, e)` implements M1 (exact file, inclusive overlap after min/max normalising).
      - `scoreCase<F extends FindingLike, E extends ExpectationLike>({ caseId, caseName, expectation, kept: F[], dropped: { finding: F; reason }[], tokensIn, tokensOut, costUsd, durationMs })`
        returns `{ result, counts }`. `result` is `EvalCaseResult`-shaped: findings with `matches`, matching first,
        capped at 50; dropped capped at 50. `counts` is uncapped.
      - `erroredCase(caseRef, reason, durationMs)` builds an errored result (no findings, nothing scored).
      - `lastResultOf(result)` returns `{ status, matches, findings }`.
    - `domain/metrics.ts`:
      - `computeMetrics(counts[])` follows the spec's Metrics over scored cases (errored excluded), with null on
        a zero divisor.
      - `deltaPts(head, base)` = `round(head·100) − round(base·100)`, or null.
      - `runStatus(counts)` is `failed` when 0 cases are scored.
      - `runCost(results)` is null if any non-errored case has `cost_usd == null`.
    - `domain/dataset.ts`:
      - `inputFingerprint(input)` = sha256 hex of `JSON.stringify([diff, files, pr.title, pr.description])`.
      - `datasetVersion(cases: { id, expectation, fingerprint }[])` = sha256 over the cases sorted by id in byte
        order, of `[id, type, file, start_line, end_line, fingerprint]`. Returns `{ version, short, cases }`.
    - `domain/expectation.ts`:
      - `addedLines(diff, file): Set<number>` collects new-side numbers of `+` lines only.
      - `validateExpectationAgainstInput(e, input)` returns `{ ok: true } | { ok: false, field: 'expectation.file' | 'expectation.end_line' | 'expectation.start_line', reason }`.
        Its checks: the file is in `input.files`; `end ≥ start`; the range touches ≥ 1 added line.
    - `domain/fragment.ts`:
      - `withFileHeaders(path, patch)` adds the headers to a `pr_files.patch`, as upstream's `synthesizeFrozenDiff` does.
      - `extractFileDiff(rawGitDiff, path)` returns the `diff --git` section whose `+++ b/` path matches, or null.
      - `buildFrozenInput({ fileDiff, path, startLine, endLine, prTitle, prBody })` returns
        `{ ok: true, input, warnings } | { ok: false, reason: 'fragment_too_large' }`. Over 65 536 chars it keeps
        only the hunks whose new-side range touches `[lo, hi]`. It clips the title to 300 and the body to 4 000.
      - `proposeCaseName(title)` makes a lowercase slug of ≤ 80 chars, falling back to `case`.
      - `draftExpectation(finding, decision)` returns the draft and its warnings (a warning when a line is < 1).
    - `domain/comparison.ts`:
      - `diffLines(a, b)` is ported from upstream `prompt-diff.ts` (an LCS line diff); ops are renamed to
        `equal | add | remove`.
      - `compareRuns(base, head)` takes structural runs `{ status, metrics, cost_usd, duration_ms, dataset_version, cases: { id, name, expectation, fingerprint }[], results: { case_id, case_name, status }[], config }`
        and returns `{ delta, same_dataset, dataset_diff, transitions, config_diff }`.
    - Reference:
      - `git show "upstream/full-functionality:server/src/modules/eval/scoring.ts"`: take `matches` and `scoreCase`;
        drop the skill, lift and `EvalRun` parts.
      - `…/prompt-diff.ts`, plus the `…/scoring.test.ts` and `…/prompt-diff.test.ts` cases.
      - `…/frozen-input.ts`: header synthesis only (its grounding reuse is wrong for EP-AC5).
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R1, R11), typescript-expert
  - **Owned paths:** `server/src/modules/eval/constants.ts`, `server/src/modules/eval/domain/types.ts`, `server/src/modules/eval/domain/matching.ts`, `server/src/modules/eval/domain/metrics.ts`, `server/src/modules/eval/domain/dataset.ts`, `server/src/modules/eval/domain/expectation.ts`, `server/src/modules/eval/domain/fragment.ts`, `server/src/modules/eval/domain/comparison.ts`, `server/test/eval-domain.test.ts`
  - **Depends-on:** none
  - **Risk:** medium (the metrics and EP-AC5 semantics live here)
  - **Known gotchas:**
    - R1: only `node:crypto` and relative domain imports. The hook blocks anything else.
    - Generics keep the caller's enum types (`Severity`) flowing into `EvalCaseResult` without casts.
    - Sort by id with a byte compare (`a < b ? -1 : a > b ? 1 : 0`), not `localeCompare`.
    - A hunk with count 0 on the new side touches nothing.
  - **Acceptance:** `cd server && pnpm exec vitest run test/eval-domain.test.ts` passes with these tests:
    - "M1: same file and overlapping lines match; adjacent lines and another file do not (EP-AC12)"
    - "M1: reversed and single-line ranges are normalised before the overlap check (EP-AC12)"
    - "must_find passes on ≥ 1 match and must_not_flag on 0; only kept findings are matched (EP-AC12)"
    - "recall, per-case precision, citation pass rate and invalid citations over scored cases; errored cases excluded (EP-AC13)"
    - "a violated must_not_flag lowers precision (EP-AC13)"
    - "only must_not_flag → recall null; zero findings everywhere → recall 0, precision and citation null (EP-AC13)"
    - "validator rejects a file outside the case files, end < start and a range touching no added line, naming the field (EP-AC5)"
    - "addedLines counts '+' lines only, not context lines"
    - "dataset version ignores case order, name, notes and tags, and changes with a range or input edit"
    - "buildFrozenInput keeps all hunks ≤ 64 KB, only touching hunks above, and fails with fragment_too_large when still above (EP-AC22)"
    - "a pr_files patch gets diff --git/---/+++ headers; PR title ≤ 300 and description ≤ 4 000 are clipped"
    - "diffLines marks added and removed prompt lines and keeps equal ones (EP-AC17)"
    - "deltas are differences of rounded percentages, null when either side is null; cost delta null when a cost is unknown (EP-AC17)"
    - "scoreCase lists matching findings first and caps findings and dropped at 50 while counts stay uncapped"
    - "runCost is null when any executed case has an unknown cost; runStatus is failed with 0 scored"

    `cd server && pnpm arch:check && pnpm typecheck` passes.

### Wave 2 — Stores, services, client foundation   (runs: parallel: T4 ∥ T5 ∥ T6 ∥ T8)

- **T4 — Infrastructure: Drizzle stores, mapper, diff source, agent source**
  - **Satisfies:** EP-AC3 (no FK from a case to its PR or review), EP-AC11 (persistence), EP-AC21 (unique conflict), EP-AC33 (every query scoped) · support (EP-AC22 "no diff")
  - **Action:**
    - `repository.ts`: `DrizzleEvalCaseStore implements EvalCaseStore`, `DrizzleEvalRunStore implements EvalRunStore`,
      and `DrizzleEvalFindingSource implements EvalFindingSource`. The finding source joins
      `findings → reviews → pull_requests → repos` and filters `pull_requests.workspace_id`.
      - `insert` catches the unique violation (pg code `23505` on `eval_cases_agent_source_uq`) and returns
        `{ conflictCaseId }` read back by `(agent_id, source_finding_id)`.
      - `insertRunning` returns `null` on a `23505` of `eval_runs_one_running_uq`.
      - `appendResult` is a single `UPDATE … SET results = results || ${JSON.stringify([r])}::jsonb, progress_done = progress_done + 1`.
      - Every read and write takes `workspaceId` and `agentId`.
    - `mapper.ts`: row → `EvalCase`, `EvalCaseSummary`, `EvalRunSummary` (`dataset.short` = the first 8 hex,
      ISO timestamps) and `StoredEvalRun`. The jsonb columns are parsed with the T1 Zod schemas.
    - `infrastructure/diff-source.ts`: `GitOrPatchDiffSource` takes structural deps
      `{ gitDiff(repo, base, head): Promise<{ raw: string }>, prFilePatch(prId, path): Promise<string | null> }`.
      It tries git first and calls `extractFileDiff(raw, path)`. On a throw or no section, it falls back to
      `withFileHeaders(path, patch)`, else null.
    - `infrastructure/agent-source.ts`: `AgentsEvalSource` takes the structural deps `{ getById, list, linkedSkills }`
      over `c.agentsRepo`, and maps rows to `EvalAgentSummary` and `EvalAgentConfig`. Skills are the
      **enabled ones only, in agent order**, with `version`, `type` and `body`.
    - Reference: `git show "upstream/full-functionality:server/src/modules/eval/repository.ts"` (agent-owned queries
      only; drop owner_kind and the skill columns).
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R4, R8), drizzle-orm-patterns, postgresql-table-design, zod
  - **Owned paths:** `server/src/modules/eval/repository.ts`, `server/src/modules/eval/mapper.ts`, `server/src/modules/eval/infrastructure/diff-source.ts`, `server/src/modules/eval/infrastructure/agent-source.ts`, `server/test/eval-infra.test.ts`, `server/test/eval-store.it.test.ts`
  - **Depends-on:** T1, T2, T3
  - **Risk:** medium
  - **Known gotchas:**
    - R4: return contract or port types, never `$inferSelect` rows.
    - R8: never import `reviews/diff-loader.ts`, `reviews/repository.ts` or `agents/repository.ts` types. Declare
      structural interfaces in this module (server INSIGHTS 2026-11-29, `server/src/modules/smart-diff/repository.ts:11`).
    - `c.git.diff` throws when the repo has no clone or the head SHA is missing. Fall back to `pr_files` without
      failing.
    - `pr_files` can hold several rows per path (no unique key): take the first non-null patch.
    - Do not edit `ports.ts`; if a port is missing, report it.
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/eval-infra.test.ts` passes with:
      - "diff source returns the finding's file section of git diff base...head"
      - "diff source falls back to the pr_files patch with headers when git fails or lacks the file"
      - "diff source returns null when neither has the file (EP-AC22)"
      - "agent source keeps only enabled skills, in agent order, with version, type and body"
      - "mapper builds EvalRunSummary with dataset.short = first 8 hex and progress from the row"
    - `pnpm exec vitest run test/eval-store.it.test.ts` passes with Docker:
      - "three concurrent appendResult calls store three results and progress.done = 3 (EP-AC11)"
      - "a second insertRunning for the same agent returns null while the first is running"
      - "the same (agent, source finding) inserted twice reports the existing case id (EP-AC21)"
      - "a case keeps its frozen input after its PR and review rows are deleted (EP-AC3)"
      - "another workspace's case and run are not found by any read or write (EP-AC33)"
    - `pnpm arch:check && pnpm typecheck` pass.

- **T5 — Case service and report service (no model calls)**
  - **Satisfies:** EP-AC2, EP-AC3, EP-AC4, EP-AC5, EP-AC6 (fixture test), EP-AC14 (reads), EP-AC17 (compare rules), EP-AC21, EP-AC22, EP-AC33 · support (EP-AC28, EP-AC29 and EP-AC32 data)
  - **Action:**
    - `application/case-service.ts`, `EvalCaseService(deps: EvalCaseServiceDeps)`:
      - `preview(ws, findingId): EvalCasePreview`. Steps:
        - load the finding; missing → 404;
        - `decision` null → 422 `untriaged`;
        - `agentId` null, or the agent is not found → 422 `no_producing_agent`;
        - get the file diff; null → 422 `no_diff`;
        - `buildFrozenInput`; too large → 422 `fragment_too_large`;
        - build the draft: `must_find` for accepted, `must_not_flag` for dismissed; `needs_confirmation` = dismissed;
        - set `existing_case_id` from `findIdBySource`.

        Preview writes nothing.
      - `create(ws, findingId, body: EvalCaseCreate): EvalCase`. Steps:
        - rerun the preview pipeline, so the input is frozen at save time;
        - an existing case → 409 `case_exists` with `details.existing_case_id`;
        - 50 cases already → 422 `case_limit`;
        - `body.expectation.type === 'must_not_flag'` without `confirm_must_not_flag === true` → 422
          `confirmation_required` (`details.field = 'confirm_must_not_flag'`);
        - semantic validation → 422 `invalid_expectation` with `details.field`;
        - `insert`: a conflict → 409.
      - `list(ws, agentId)`: an unknown agent → 404; otherwise fill `last_result` from `runs.latestFinished`.
      - `get`, `update` and `remove` (all 404 when not found). `update` revalidates a changed expectation against the
        stored input (422 with the field) and changes nothing on failure.
    - `application/report-service.ts`, `EvalReportService(deps: EvalReportServiceDeps)`:
      - `listRuns(ws, agentId): EvalRunList` → 404 for an unknown agent; `runs.list(…, 50)`; `callout: null`
        (Phase 2).
      - `getRun(ws, agentId, runId): EvalRunDetail`.
      - `compare(ws, agentId, baseId, headId): EvalRunComparison`:
        - the same id → 422 `invalid_comparison`;
        - a missing run → 404;
        - a run still `running` → 422 `invalid_comparison`;
        - otherwise `compareRuns`.
      - `dashboard(ws): EvalDashboard`: every agent (`agents.list`) with `cases` from `countByAgent`, `latest`
        (newest run, any status) and `trend` (≤ 10 finished runs, oldest → newest); plus `recent_runs` from
        `runs.recent(ws, 20)`.
    - Errors use `NotFoundError` or `AppError(code, message, status, details)` from `platform/errors.ts`.
    - Reference: `git show "upstream/full-functionality:server/src/modules/eval/service.ts"`. Read only lines 243-358
      (create from finding), 575-633 (case CRUD), 1260-1318 (compare) and 1401-1511 (dashboard and agent detail);
      everything about skills is out of scope.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R3, R5, R11), zod, security, typescript-expert
  - **Owned paths:** `server/src/modules/eval/application/case-service.ts`, `server/src/modules/eval/application/report-service.ts`, `server/test/eval-case-service.test.ts`, `server/test/eval-report-service.test.ts`, `server/test/eval-fixtures.test.ts`
  - **Depends-on:** T1, T2, T3
  - **Risk:** medium
  - **Known gotchas:**
    - R3: the constructor takes the deps object only; no `Container`, no Drizzle.
    - Use the fakes from `test/helpers/eval-fakes.ts`; never edit them (T1's file). Small extra stubs go inline in
      your tests.
    - Untrusted text (titles, PR text, names) is never interpolated into log messages.
    - Do not edit `ports.ts` or `domain/*`; report any gap.
  - **Acceptance:** `cd server && pnpm exec vitest run test/eval-case-service.test.ts test/eval-report-service.test.ts test/eval-fixtures.test.ts` passes with:
    - "preview of an accepted finding returns the slug name, the frozen fragment and a must_find draft, and writes nothing (EP-AC2)"
    - "preview of a dismissed finding returns a must_not_flag draft with needs_confirmation (EP-AC2)"
    - "preview answers 422 untriaged / no_producing_agent / no_diff / fragment_too_large (EP-AC22)"
    - "preview names an existing case; create answers 409 with existing_case_id and stores nothing (EP-AC21)"
    - "create stores one case owned by the producing agent with the edited name and expectation and the input frozen at save time (EP-AC3)"
    - "must_not_flag without confirm_must_not_flag → 422 confirmation_required, nothing stored (EP-AC4)"
    - "create and update answer 422 invalid_expectation naming expectation.file / end_line / start_line and change nothing (EP-AC5)"
    - "create answers 422 case_limit at 50 cases"
    - "list fills last_result from the latest finished run; never-run cases have null"
    - "compare returns deltas and the prompt diff; the same run or an unfinished run → 422; an unknown run → 404 (EP-AC17)"
    - "dashboard lists every agent with model, cases, latest run and ≤ 10 trend points oldest → newest, plus ≤ 20 recent runs"
    - "every case and report read leaves SpyLlm at 0 calls (EP-AC14)"
    - "another workspace's finding, agent, case or run → 404, nothing changes (EP-AC33)"
    - "the curated set has ≥ 8 cases, ≥ 4 must_find and ≥ 4 must_not_flag, each valid per EP-AC5 (EP-AC6)"
    - "no curated PR description or diff comment names its planted defect"

    `pnpm arch:check && pnpm typecheck` pass.

- **T6 — Run service and executor (background execution, snapshot, metrics)**
  - **Satisfies:** EP-AC8, EP-AC9, EP-AC10, EP-AC11, EP-AC14, EP-AC18 (mocked), EP-AC23, EP-AC24
  - **Action:**
    - `application/executor.ts`: `runCase(snapshotCase, config: EvalAgentConfig, llm, deps: { parseDiff, verbose }, ctx)`.
      - It calls `reviewPullRequest` with exactly:
        - `{ systemPrompt, model, diff: parseDiff(input.diff), llm, strategy }`;
        - `skills`: the blocks `### Skill: <name> (<type>)\n<body.trim()>`, only when there are any;
        - `prDescription`: `"Title: <title>\n\n<description>"`, omitted when both are empty;
        - `task: EVAL_TASK_LINE`;
        - `correlationId`;
        - `logger: createPromptLogger(ctx.logger, { correlationId, runId, caseId }, verbose)`.
      - The call is wrapped in `CASE_TIMEOUT_MS`.
      - It returns `scoreCase(…)` over `outcome.review.findings` and `outcome.dropped`, or an `erroredCase` with
        `timeout | invalid_output | provider_error`.
    - `application/run-service.ts`, `EvalRunService(deps: EvalRunServiceDeps)`, `start(ws, agentId, ctx): EvalRunSummary`. Steps:
      1. Load `getConfig`; missing → 404.
      2. `cases.snapshot`; empty → 422 `no_cases`.
      3. `hasRunning` → 409 `run_in_progress`.
      4. `llm = await getLlm(config.provider)`: a ConfigError propagates as 500 and no run is created.
      5. Compute the fingerprints and the dataset version, and build `EvalConfigSnapshot`.
      6. `insertRunning`; null → 409.
      7. `background(() => this.execute(...))`.
      8. Return the summary.
    - `execute`:
      - A pool of `RUN_CONCURRENCY` workers drains the in-memory snapshot. Each result goes through
        `appendResult(capped)`; the uncapped counts stay in memory.
      - At the end it calls `finish` with the metrics (or null when failed), status, cost, tokens and duration.
        A failed run gets `error` "every case errored".
      - It writes exactly one `ctx.logger.info({ event: 'eval.run', runId, agentId, agentVersion, dataset: short, cases, scored, errored, recall, precision, citationPassRate, invalidCitations, tokensIn, tokensOut, costUsd, durationMs, status }, 'eval run finished')`
        line, with no prompt, diff, PR or finding text.
      - Any unexpected throw → `finish` as failed with the message.
    - Reference: `git show "upstream/full-functionality:server/src/modules/eval/executor.ts"` (`runCase` only, not
      `buildArms`), `…/service.ts` lines 643-808 (`startRun`, `executeRun`) and `…/service.test.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R3, R7, R11), security, typescript-expert, zod
  - **Owned paths:** `server/src/modules/eval/application/executor.ts`, `server/src/modules/eval/application/run-service.ts`, `server/test/eval-executor.test.ts`, `server/test/eval-run-service.test.ts`, `server/test/eval-sensitivity.test.ts`
  - **Depends-on:** T1, T2, T3
  - **Risk:** high (background concurrency, snapshot isolation, error mapping)
  - **Known gotchas:**
    - The application ring may import `@devdigest/reviewer-core`, `platform/errors.ts` and `platform/prompt-log.ts`,
      but never `adapters/*`: `parseDiff` comes in through deps (R3, R7). Never edit reviewer-core.
    - `costUsd` null means unknown; never coerce it to 0 (server INSIGHTS 2026-11-22).
    - The adapters throw plain errors for invalid structured output. Classify by type first, then by message
      (server INSIGHTS 2026-12-06, `server/src/modules/onboarding/service.ts:26`).
    - Two zod instances (server vs reviewer-core): match `ZodError` by shape, not `instanceof` (`server/CLAUDE.md`
      Gotchas).
    - The sensitivity test's scripted provider identifies the case by the `+++ b/<path>` line in the user message,
      and the prompt variant by the system message: the seeded `SECURITY_REVIEWER_PROMPT` from
      `server/src/db/seed-prompts.ts`, that prompt plus "Also flag unused imports as suggestions.", or the bad
      formatting-linter prompt. Answers:
      - baseline: one finding on each `must_find` range;
      - changed: the same minus one `must_find`;
      - bad: one finding per added line (`addedLines`) in every case.
      The findings must satisfy the `Review` schema.
    - Do not edit `ports.ts`, `domain/*` or the fakes; report any gap.
  - **Acceptance:** `cd server && pnpm exec vitest run test/eval-executor.test.ts test/eval-run-service.test.ts test/eval-sensitivity.test.ts` passes with:
    - "model input holds only the snapshotted prompt, enabled skill bodies, frozen diff and frozen PR title/description; name, notes and expectation sentinels are absent (EP-AC10)"
    - "no '## Repo skeleton', '## Callers of changed symbols', '## Project context', '## Relevant memory' or '## PR intent & scope' section is sent (EP-AC10)"
    - "PR title and description sit inside the untrusted pr-description block, never in the task line"
    - "errors map to invalid_output, timeout and provider_error"
    - "start answers a running summary with progress 0/N and the dataset version, then runs one engine review per snapshotted case (EP-AC8)"
    - "an expectation edit, a prompt edit and an added or deleted case after start do not change the run (EP-AC9)"
    - "a finished run stores dataset version, config snapshot with skill versions, per-case results, metrics, tokens, cost and duration (EP-AC11)"
    - "1 of 3 cases fails → completed, errored 1, metrics over 2; all fail → failed, metrics null (EP-AC23)"
    - "no cases → 422, a running run → 409, no API key → 500 config_error; none creates a run or calls the model (EP-AC24)"
    - "at most 3 cases execute at once"
    - "exactly one eval.run log line per finished run, with no prompt, diff, PR or finding text"
    - "scripted provider on the curated set: baseline recall 1 / precision 1, changed recall 0.75, bad precision 0.5, so the bad run's precision is ≥ 20 points below baseline (EP-AC18)"
    - "scoring, metrics and deltas make 0 LLM calls; only case execution calls the model (EP-AC14)"

    `pnpm arch:check && pnpm typecheck` pass.

- **T8 — Client data layer, eval messages, shared eval components**
  - **Satisfies:** EP-AC15 (tiles), EP-AC31 (polling), EP-AC5 (client "valid / invalid JSON") · support (T9–T12)
  - **Action:**
    - `client/src/lib/queries/evalQueries.ts` (no `'use client'`):
      - `all`, `preview(findingId)` (`retry: false`, `staleTime: 0`), `casesAll(agentId)`,
        `cases(agentId, latestFinishedRunId)` (key `[...casesAll, latestFinishedRunId ?? 'none']`,
        `placeholderData: keepPreviousData`);
      - `runsAll(agentId)`, `runs(agentId)` (`refetchInterval: (q) => q.state.data?.runs.some((r) => r.status === 'running') ? EVAL_POLL_MS : false`, with `EVAL_POLL_MS = 2000` exported here);
      - `compare(agentId, base, head)`, `dashboardKey()`, `dashboard()` (same polling rule).
    - `client/src/lib/queries/evalMutations.ts`:
      - `createCase` (`{ findingId, body }`), which invalidates `casesAll(agent_id)` and `dashboardKey()`;
      - `updateCase` and `deleteCase` (`{ agentId, caseId, … }`);
      - `startRun(agentId)` with `retry: false` and `meta: { inlineError: true }`, which invalidates
        `runsAll(agentId)` and `dashboardKey()`.

      Invalidation goes through `context.client`.
    - Nine one-hook files in `client/src/lib/hooks/`: `useGetEvalCasePreview`, `useCreateEvalCase`, `useGetEvalCases`,
      `useUpdateEvalCase`, `useDeleteEvalCase`, `useStartEvalRun`, `useGetEvalRuns`, `useCompareEvalRuns`,
      `useGetEvalDashboard`.
    - `client/src/lib/evalFormat.ts`:
      - `formatPct(v | null)` → "82%" or "—";
      - `deltaPts(head, base)` (same rule as the server);
      - `deltaLabel(pts)` → "▲ 4 pts", "▼ 2 pts" or "± 0 pts", with the text sign carrying the meaning, not colour;
      - `passLabel(metrics)` → "17/20";
      - `latestFinished(runs)` and `previousFinished(runs)`.

      Reuse `formatCost` / `formatTokens` from `src/lib/format.ts`.
    - `client/messages/en/eval.json`: rewrite it with every Phase 1 key, in these sections:
      - `common`: metric labels, `invalidCount` "{count} invalid", pass, outcome labels (passed / failed / errored /
        never run), run statuses, the 5 error-reason labels, retry, loadError, "—";
      - `preview`: action "Turn into eval case", title, name, tabs Diff / Files / PR meta, expectation, valid JSON /
        invalid JSON, Draft badge, confirm "The agent must not flag this location", save, saving, cancel, existing
        case + open link, warnings, the 422 reasons `untriaged`, `no_producing_agent`, `no_diff`,
        `fragment_too_large`, `case_limit`, `confirmation_required` and `invalid_expectation`, saved toast;
      - `evalsTab`: metrics title, "View full dashboard →", cases heading, "{passed}/{total} passing", Run evals,
        "Running {done}/{total}…", empty state pointing to "Turn into eval case", row text "expects a match at
        {file}:{lines} · got {count}", never run, edit, delete + confirm, the edit modal (name, notes, save, cancel);
      - `runs`: column headers (started, status, version, model, dataset, recall, precision, citation, pass, cost,
        duration), "Select run v{version}, {time}", "{count} selected", Compare, empty;
      - `compare`: "Compare v{base} → v{head}", metric rows, cost, prompt diff, added / removed sr labels, no prompt
        change, same / different dataset note, close;
      - `agentPage`: back "All agents", subtitle, Run eval, trend title, legend, empty states;
      - `dashboard`: title, subtitle, "Last run v{version} · {time} · {passed}/{scored} pass", recent runs, empty;
      - `page`: crumbs.

      Keep the existing `page.crumb*` keys.
    - `client/src/components/EvalMetricTiles/EvalMetricTiles.tsx` (+ `styles.ts`, test). Props:
      `{ latest: EvalRunSummary | null; previous: EvalRunSummary | null; variant: 'tab' | 'page'; trends?: { recall: number[]; precision: number[]; citation: number[] } }`.
      `tab` shows 4 tiles (recall, precision, citation + "N invalid", pass x/y with errored apart). `page` shows 3 tiles
      with sparklines (vendor `Sparkline`). No finished run → no values.
    - `client/src/components/ExpectationJsonField/ExpectationJsonField.tsx` (+ test). It shows a labelled textarea
      and parses with `JSON.parse` + `EvalExpectation.safeParse`, a value import from `@devdigest/shared`. It reports
      `onChange(parsed | null)`, shows the "valid JSON" / "invalid JSON" chip, and names the first issue path.
    - `client/src/components/FrozenInputTabs/FrozenInputTabs.tsx`: read-only Diff (mono `<pre>`), Files and PR meta
      tabs using the vendor `Tabs`. Every value renders as plain text.
    - Reference: `git show "upstream/full-functionality:client/src/lib/hooks/eval.ts"`. Split it into queryOptions,
      mutationOptions and one hook per file; drop the skill hooks.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture (DATA-1…4, STR-2, CNS-1), react-best-practices, react-testing-library, typescript-expert
  - **Owned paths:** `client/src/lib/queries/evalQueries.ts`, `client/src/lib/queries/evalQueries.test.ts`, `client/src/lib/queries/evalMutations.ts`, `client/src/lib/hooks/useGetEvalCasePreview.ts`, `client/src/lib/hooks/useCreateEvalCase.ts`, `client/src/lib/hooks/useGetEvalCases.ts`, `client/src/lib/hooks/useUpdateEvalCase.ts`, `client/src/lib/hooks/useDeleteEvalCase.ts`, `client/src/lib/hooks/useStartEvalRun.ts`, `client/src/lib/hooks/useGetEvalRuns.ts`, `client/src/lib/hooks/useCompareEvalRuns.ts`, `client/src/lib/hooks/useGetEvalDashboard.ts`, `client/src/lib/evalFormat.ts`, `client/src/lib/evalFormat.test.ts`, `client/messages/en/eval.json`, `client/src/components/EvalMetricTiles/**`, `client/src/components/ExpectationJsonField/**`, `client/src/components/FrozenInputTabs/**`
  - **Depends-on:** T1
  - **Risk:** medium (four Wave 3 UI tasks build on it)
  - **Known gotchas:**
    - No `'use client'` on query or mutation factories (NXT-1). No barrels (STR-3). Hooks take only query parameters
      (DATA-3).
    - Zod enums and schemas can be imported as values from `@devdigest/shared` (client INSIGHTS 2026-11-29).
    - `pnpm typecheck` includes tests under `noUncheckedIndexedAccess`; index with `?.`.
    - Inline errors use `role="alert"`; the toast region already owns `role="status"` (client INSIGHTS 2026-11-29).
    - Biome: format only your own folders (client INSIGHTS 2026-12-06).
  - **Acceptance:** `cd client && pnpm exec vitest run src/lib/evalFormat.test.ts src/lib/queries/evalQueries.test.ts src/components/EvalMetricTiles src/components/ExpectationJsonField` passes with:
    - "ratios render as integer %, null as —; deltas carry ▲/▼ and a sign; unknown cost is —"
    - "the runs and dashboard queries poll every 2 s while a run is running and stop when none is (EP-AC31)"
    - "tiles show recall, precision, citation with 'N invalid' and pass x/y from the latest finished run, each ratio with its delta to the previous finished run (EP-AC15)"
    - "no finished run → tiles show no metric values (EP-AC32)"
    - "invalid JSON shows 'invalid JSON' and reports null; a valid expectation shows 'valid JSON'; a shape error names the field (EP-AC5)"

    `pnpm typecheck` passes. `pnpm exec biome lint` passes on the owned paths.

### Wave 3 — Routes and UI surfaces   (runs: parallel: T7 ∥ T9 ∥ T10 ∥ T11 ∥ T12)

- **T7 — Wiring, routes, registration, integration test, `verify:l06`**
  - **Satisfies:** EP-AC20 · integration halves of EP-AC2, EP-AC3, EP-AC4, EP-AC5, EP-AC8, EP-AC11, EP-AC14, EP-AC17, EP-AC21, EP-AC22, EP-AC23, EP-AC24, EP-AC33
  - **Action:**
    - `wiring.ts` → `createEvalServices(c: Container)` returns `{ cases, reports, runs }`:
      - the stores over `c.db`;
      - `AgentsEvalSource` over `c.agentsRepo`;
      - `GitOrPatchDiffSource` over `c.git.diff` + a `pr_files` patch read;
      - `getLlm: (p) => c.llm(p)`;
      - `parseDiff: parseUnifiedDiff` (adapter);
      - `now: () => new Date()`;
      - `background: (task) => void task().catch(…)`;
      - `verbose: c.config.promptLogVerbose`.
    - `routes.ts`: thin routes, one service call each, Zod `params`, `body`, `querystring` and `response`:

      | Method | Path | Code | Service call |
      |---|---|---|---|
      | `GET` | `/findings/:id/eval-case-preview` | 200 `EvalCasePreview` | `cases.preview` |
      | `POST` | `/findings/:id/eval-case` (body `EvalCaseCreate`) | 201 `EvalCase` | `cases.create` |
      | `GET` | `/agents/:id/eval-cases` | 200 `EvalCaseSummary[]` | `cases.list` |
      | `GET` | `/agents/:id/eval-cases/:caseId` | 200 `EvalCase` | `cases.get` |
      | `PATCH` | `/agents/:id/eval-cases/:caseId` (body `EvalCasePatch`) | 200 `EvalCase` | `cases.update` |
      | `DELETE` | `/agents/:id/eval-cases/:caseId` | 204 | `cases.remove` |
      | `POST` | `/agents/:id/eval-runs` | 202 `EvalRunSummary` | `runs.start(…, { correlationId: req.id, logger: req.log })` |
      | `GET` | `/agents/:id/eval-runs` | 200 `EvalRunList` | `reports.listRuns` |
      | `GET` | `/agents/:id/eval-runs/compare?base=&head=` | 200 `EvalRunComparison` | `reports.compare` |
      | `GET` | `/agents/:id/eval-runs/:runId` | 200 `EvalRunDetail` | `reports.getRun` |
      | `GET` | `/eval/dashboard` | 200 `EvalDashboard` | `reports.dashboard` |

      `POST /agents/:id/eval-runs` carries `config: { rateLimit: { max: 5, timeWindow: '1 minute' } }`. Param
      schemas are local (`{ id: uuid, caseId: uuid }`, `{ id: uuid, runId: uuid }`, query `{ base: uuid, head: uuid }`).
    - `server/src/modules/index.ts`: append `import evalRoutes from './eval/routes.js';` and the entry `evals: evalRoutes,`.
    - `server/package.json`: add `"verify:l06": "vitest run test/eval-contract.test.ts test/eval-domain.test.ts test/eval-fixtures.test.ts test/eval-case-service.test.ts test/eval-report-service.test.ts test/eval-run-service.test.ts test/eval-executor.test.ts test/eval-sensitivity.test.ts test/eval-infra.test.ts test/eval-route.test.ts test/eval-seed.it.test.ts test/eval-store.it.test.ts test/eval.it.test.ts"`.
    - `server/test/eval.it.test.ts` follows `server/test/brief.it.test.ts`:
      - Testcontainers with `startPg` + `seed`;
      - `buildApp({ config, db, overrides: { llm: { openrouter: <switchable MockLLMProvider>, openai: …, anthropic: … }, secrets: new MockSecretsProvider() } })`;
      - a `makeTriagedFinding(decision, opts)` helper that inserts a repo, PR, `pr_files` patch, review and finding;
      - a `waitForRun` poll loop over `GET …/eval-runs/:runId` (≤ 10 s, no fixed sleeps).

      It makes no real model calls.
    - Reference: `git show "upstream/full-functionality:server/src/modules/eval/routes.ts"` (the path names differ;
      ours follow the spec) and `git show "upstream/full-functionality:server/test/eval.it.test.ts"`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** fastify-best-practices, onion-architecture (R2, R6), zod, security, typescript-expert
  - **Owned paths:** `server/src/modules/eval/wiring.ts`, `server/src/modules/eval/routes.ts`, `server/src/modules/index.ts` (append two lines only), `server/package.json` (one script line), `server/test/eval-route.test.ts`, `server/test/eval.it.test.ts`
  - **Depends-on:** T4, T5, T6
  - **Risk:** medium (the largest test file; ≈ 40 min)
  - **Known gotchas:**
    - `eval` cannot be an import binding in an ES module (strict mode): name it `evalRoutes`.
    - The static `/eval-runs/compare` segment beats the `:runId` param in find-my-way. Keep both routes and test
      the compare path.
    - Rate limits are off under `NODE_ENV=test`. The 429 test builds a second app with `NODE_ENV=development`
      (`server/src/app.ts:109`).
    - `reply.code(202)` and `reply.code(204).send()`.
    - R2: routes import `wiring`, contracts and `_shared` only.
    - Do not reformat `modules/index.ts` and do not touch any other `package.json` key or the lockfile.
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/eval-route.test.ts` passes with "all 11 eval routes are registered and
      answer 422 on a non-uuid id".
    - `pnpm exec vitest run test/eval.it.test.ts` passes with Docker:
      - "migrations apply and every eval GET answers 200 (EP-AC20)"
      - "preview writes 0 rows; save stores one case under the producing agent; the case is complete after its PR and review are deleted (EP-AC2, EP-AC3)"
      - "must_not_flag without confirmation → 422, nothing stored (EP-AC4)"
      - "an expectation that touches no changed line → 422 naming the field (EP-AC5)"
      - "saving the same finding twice → 409 with details.existing_case_id (EP-AC21)"
      - "preview 422 for untriaged, agentless, no-diff and > 64 KB fragments (EP-AC22)"
      - "POST run → 202 running; the mock LLM is called once per case; GET detail has dataset version, config snapshot, results, metrics, tokens, cost and duration (EP-AC8, EP-AC11)"
      - "1 of 3 cases fails → completed with errored 1 and metrics over 2 (EP-AC23)"
      - "no cases → 422, a second POST while running → 409, no OpenRouter key → 500 config_error, and no run row is created (EP-AC24)"
      - "compare two finished runs → deltas and prompt diff; the same run twice → 422 (EP-AC17)"
      - "every eval GET makes 0 mock-LLM calls (EP-AC14)"
      - "another workspace's finding, agent, case and run → 404 (EP-AC33)"
      - "the 6th POST /agents/:id/eval-runs within a minute → 429"
    - `pnpm verify:l06` passes. `pnpm arch:check && pnpm typecheck` pass. `pnpm exec vitest run --exclude '**/*.it.test.ts'` passes.

- **T9 — "Turn into eval case" on FindingCard + preview modal**
  - **Satisfies:** EP-AC1, EP-AC2, EP-AC4, EP-AC5 (client), EP-AC21, EP-AC22 (inline)
  - **Action:**
    - `FindingCard.tsx`: when `accepted_at` or `dismissed_at` is set, render a `Button` "Turn into eval case" right
      **after** Dismiss in the actions row. It opens `EvalCasePreviewModal` (local state). Untriaged findings show
      nothing.
    - New `_components/EvalCasePreviewModal/EvalCasePreviewModal.tsx` (+ `helpers.ts`, `styles.ts`, tests). It is
      rendered through `createPortal(…, document.body)` around the vendor `Modal`, with the mockup 6 layout:
      - left: name input + `FrozenInputTabs`;
      - right: `ExpectationJsonField`, a "Draft" badge for `must_not_flag`, and the confirmation checkbox when the
        expectation type is `must_not_flag`;
      - footer: Cancel and Save. There is no "Run case" and no "Run on save" (Non-goals).

      Data comes from `useGetEvalCasePreview(findingId)` and `useCreateEvalCase()`. Save is disabled while any of
      these holds: the JSON is invalid, the range touches no added line (`helpers.ts` `touchesAddedLine(diff, file, start, end)`),
      the confirmation is missing for `must_not_flag`, or `existing_case_id` is set. Every 422 reason shows inline with
      `role="alert"`; a 422 field error names the field; a 409 shows the existing case with a link to
      `/agents/<agentId>?tab=evals`. On success: a toast, then close.
    - In `FindingCard.test.tsx` and `FindingsPanel.test.tsx`, switch the providers to `renderWithProviders` (or add
      the `eval` namespace), so the new `useTranslations("eval")` resolves.
    - Reference: `git show "upstream/full-functionality:client/src/components/eval-case-editor/CaseEditorPanel.tsx"`
      (layout only) and `…/FindingCard/FindingCard.tsx` (button placement only; no `SkillEvalMenu`).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, react-testing-library, security
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx`, `…/FindingCard/FindingCard.test.tsx`, `…/FindingCard/styles.ts`, `…/_components/EvalCasePreviewModal/**`, `…/_components/FindingsPanel/FindingsPanel.test.tsx` (providers only)
  - **Depends-on:** T8
  - **Risk:** medium
  - **Known gotchas:**
    - The vendor `Modal` is a `position: fixed` overlay, not a portal (`client/src/vendor/ui/kit/Modal.tsx:24`).
      Portal it out of the card.
    - The panel's j/k/a/d shortcuts already ignore events while a `[role="dialog"]` is open
      (`FindingsPanel/helpers.ts:41-49`).
    - Keep the card's border longhands (client INSIGHTS 2026-11-29).
    - No `useEffectEvent` (client INSIGHTS 2026-11-30).
    - Use no second `role="status"`.
    - Do not edit `eval.json`; report a missing key.
    - `FindingCard/index.ts` is a legacy barrel; leave it.
    - Render names, PR text and diffs as plain text (no `Markdown`).
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/FindingCard" "src/app/repos/[repoId]/pulls/[number]/_components/EvalCasePreviewModal" "src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel"` passes with:
    - "Turn into eval case shows after Dismiss on accepted and dismissed findings, never on untriaged ones (EP-AC1)"
    - "an accepted finding opens a preview with the proposed name, Diff · Files · PR meta tabs and a must_find expectation; nothing is POSTed before Save (EP-AC2)"
    - "a dismissed finding shows a Draft must_not_flag; Save stays disabled until 'The agent must not flag this location' is checked (EP-AC4)"
    - "invalid JSON or a range that touches no changed line disables Save; a 422 field error is shown inline (EP-AC5)"
    - "an existing case is named and linked, and a 409 on save shows it (EP-AC21)"
    - "a 422 preview reason is shown inline with role=alert (EP-AC22)"

    `pnpm typecheck` passes.

- **T10 — AgentEditor Evals tab**
  - **Satisfies:** EP-AC7, EP-AC15, EP-AC31, EP-AC32
  - **Action:**
    - `constants.ts`: add `{ key: "evals", labelKey: "editor.tabs.evals", icon: "FlaskConical" }` after `context`.
    - `AgentEditor.tsx`: render `<EvalsTab agentId={agent.id} />` for `tab === "evals"`, and update the header comment.
    - New `_components/EvalsTab/EvalsTab.tsx` (+ `CaseRow.tsx`, `EditCaseModal.tsx`, `styles.ts`, tests), with the
      mockup 5 layout:
      - a header with a "View full dashboard →" link to `/eval/agents/<id>`;
      - `EvalMetricTiles variant="tab"` from the latest and previous finished runs (`useGetEvalRuns`);
      - "Eval cases" with "N/M passing" (passed ÷ cases with a last result) and **Run evals**. Run is disabled with no
        cases or while a run is running; while running it shows "Running done/total…";
      - case rows from `useGetEvalCases(agentId, latestFinishedRunId)`: a status icon + text, the name, the type, the
        "severity · category" tag, "expects a match at file:lines · got N", Edit and Delete.

      `EditCaseModal` edits the name, notes and expectation (`ExpectationJsonField` + read-only `FrozenInputTabs`)
      through `useUpdateEvalCase`. Delete asks for confirmation and calls `useDeleteEvalCase`. The states are
      skeleton, empty (pointing to "Turn into eval case"), never run (no values) and load error (`role="alert"` +
      Retry).
    - Update `AgentEditor.test.tsx` if it asserts the tab list.
    - Reference: `git show "upstream/full-functionality:client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalsTab.tsx"`, `…/MetricTiles.tsx` and `…/EvalsTab.test.tsx`, plus `client/src/components/eval-case-editor/{CaseList,CaseRow}.tsx` on the same ref.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.test.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/**`
  - **Depends-on:** T8
  - **Risk:** medium
  - **Known gotchas:**
    - user-event keyboard tests hang under `vi.useFakeTimers()`. Use real timers and `findBy` for the polling flow;
      mock fetch to return `running` and then `completed` (client INSIGHTS 2026-11-29).
    - `next/link` renders a plain `<a>` in jsdom: assert the `href`.
    - The page validates `?tab=` against `TABS` (`client/src/app/agents/[id]/page.tsx:17`), so the new key works
      once it is in `constants.ts`.
    - Do not edit `eval.json`.
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/agents/[id]/_components/AgentEditor"` passes with:
    - "lists cases with name, type, severity · category tag, outcome with match count, edit and delete, and 'N/M passing' (EP-AC7)"
    - "tiles show the latest finished run with deltas to the previous one (EP-AC15)"
    - "Run evals shows done/total progress, disables Run while running, and shows the finished run without a reload (EP-AC31)"
    - "no cases → empty state pointing to 'Turn into eval case', Run disabled; never run → no metric values (EP-AC32)"
    - "edit saves name, notes and expectation; delete removes the case after confirmation"
    - "the Evals tab is listed and renders the Evals view"

    `pnpm typecheck` passes.

- **T11 — Agent eval page: tiles, trend, run history, Compare**
  - **Satisfies:** EP-AC16, EP-AC17, EP-AC29, EP-AC32
  - **Action:**
    - `client/src/app/eval/agents/[agentId]/page.tsx`: a thin async server page (`params` is a Promise) that renders
      `<EvalAgentView agentId={agentId} />`.
    - `_components/EvalAgentView/` (`'use client'` entry; + `RunHistoryTable.tsx`, `TrendChart.tsx`,
      `CompareModal.tsx`, `styles.ts`, tests), with the mockup 3 layout inside `AppShell` (crumbs from `eval.json` `page.*`, ending
      Eval Dashboard › agent):
      - "‹ All agents" back to `/eval`;
      - the name and model badge (`useAgent` from `lib/hooks/agents.ts`);
      - **Run eval** (`useStartEvalRun`; same disable rules as T10);
      - `EvalMetricTiles variant="page"` with sparklines;
      - `TrendChart`: vendor `LineChart`, three series over ≤ 20 finished runs, `yMin 0`, `yMax 1`;
      - `RunHistoryTable`: newest first, with checkboxes labelled "Select run v{version}, {time}" and columns
        started, status, version, model, short dataset, recall, precision, citation, pass x/y, cost and duration;
      - Compare, enabled only with exactly two **finished** runs selected.

      `CompareModal` (`useCompareEvalRuns(agentId, base, head)`, base = older) shows old → new and the delta for
      recall, precision, citation and cost, plus the system prompt diff. Added and removed lines are marked with
      `+` / `−` text and sr labels, not colour alone. No "Promote" (Non-goal); no change lists (Phase 2).
    - The table is the text equivalent of the chart.
    - Reference: `git show "upstream/full-functionality:client/src/app/eval/agents/[agentId]/_components/EvalAgentDetailView/EvalAgentDetailView.tsx"`,
      plus `…/RunHistoryTable.tsx`, `…/TrendChart.tsx`, `…/CompareModal.tsx`, `…/MetricTilesWithDelta.tsx` and their
      tests. Drop the agent switcher and the "30 days" filter (Non-goals).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, next-best-practices, react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/eval/agents/[agentId]/page.tsx`, `client/src/app/eval/agents/[agentId]/_components/**`
  - **Depends-on:** T8
  - **Risk:** medium
  - **Known gotchas:**
    - recharts' `ResponsiveContainer` measures 0 × 0 in jsdom: assert the table and tiles, not the chart.
    - A new route folder needs `pnpm typecheck` (which runs `next typegen`), not bare `tsc` (client INSIGHTS 2026-11-29).
    - Do not import from `app/eval/_components` (T12 writes it in parallel; STR-1 allows it later).
    - Do not edit `eval.json`.
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/eval/agents"` passes with:
    - "lists runs newest first with start time, status, version, model, short dataset, three metrics, pass x/y, cost and duration (EP-AC16)"
    - "Compare is enabled only with exactly 2 finished runs selected; checkboxes are labelled 'Select run v<N>, <time>' (EP-AC17)"
    - "Compare shows base → head with deltas for recall, precision, citation and cost and the prompt diff with added and removed lines marked (EP-AC17)"
    - "shows tiles with deltas, a trend over up to 20 finished runs and the history (EP-AC29)"
    - "an agent with no runs shows the empty state and no metric values (EP-AC32)"

    `pnpm typecheck` passes.

- **T12 — Eval Dashboard page + sidebar item**
  - **Satisfies:** EP-AC28, EP-AC32 · support (EP-AC29 entry)
  - **Action:**
    - `client/src/vendor/ui/nav.ts`: in the `NAV` group that holds `skills` and `conventions`, after `conventions`, add
      `{ key: "eval", label: "Eval Dashboard", icon: "Gauge", href: "/eval" }` (not repo-scoped).
      `activeKeyFor` already maps `/eval`, and `shell.json` already has `nav.eval`.
    - `client/src/app/eval/page.tsx`: a thin server page that renders `<EvalDashboardView />`.
    - `_components/EvalDashboardView/` (`'use client'`; + `AgentEvalCard.tsx`, `RecentRunsTable.tsx`, `styles.ts`,
      test), with the mockup 2 layout: one card per agent showing the name (a stretched link to
      `/eval/agents/<id>`), the model, "Last run v{version} · {time} · {passed}/{scored} pass", recall, prec and cite,
      and a `Sparkline` of ≤ 10 points. The "Recent eval runs · all agents" table shows ≤ 20 runs with status. No "Run
      all agents" (Non-goal). States: skeleton, empty, and error with `role="alert"` + Retry.
    - Reference: `git show "upstream/full-functionality:client/src/app/eval/_components/EvalDashboardView/EvalDashboardView.tsx"`,
      plus `…/AgentSummaryRow.tsx`, `…/RecentRunsTable.tsx` and the test (no `RunAllModal`, no `SkillSummaryRow`).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/nav.test.ts`, `client/src/app/eval/page.tsx`, `client/src/app/eval/_components/**`
  - **Depends-on:** T8
  - **Risk:** low
  - **Known gotchas:**
    - Stretched links: anything that must stay clickable on top needs `position: relative; z-index: 2` (client
      INSIGHTS 2026-11-29).
    - Do not edit `eval.json`.
  - **Acceptance:** `cd client && pnpm exec vitest run src/app/eval/_components src/vendor/ui/nav.test.ts` passes with:
    - "Eval Dashboard sits in the Skills/Conventions nav group after Conventions at /eval, not repo-scoped (EP-AC28)"
    - "lists every agent with model, latest run (version, time, pass x/y, three metrics) and a sparkline, plus recent runs with status (EP-AC28)"
    - "an agent card links to /eval/agents/<id>"
    - "an agent without runs shows its empty state and no metric values (EP-AC32)"

    `pnpm typecheck` passes.

### Main-session verification (no implementer)
- **V0 (after W1):**
  - Check the shared dev DB: `docker exec devdigest-postgres psql -U devdigest -d devdigest -tAc "select count(*) from eval_cases; select count(*) from eval_runs"` → 0 and 0.
  - Compare `select count(*) from drizzle.__drizzle_migrations` with `ls server/src/db/migrations/*.sql | wc -l` minus 2 (server INSIGHTS 2026-12-06).
  - Run `cd server && pnpm db:migrate && pnpm db:seed && pnpm db:seed`, then count the Security Reviewer's
    `eval_cases`: 8 after each seed (the EP-AC6 command check).
- **V1 (after W3):**
  - `cd server && pnpm verify:l06` (keep the output for EP-AC20);
  - every wave-gate command;
  - `git diff main --stat -- server/src/db/migrations` shows only additions (D3).
- **V2 (live; no wave edits the server at this point, root INSIGHTS 2026-12-06):** run a `python3 -I -` heredoc
  against `:3001`. Steps:
  1. Find the Security Reviewer and keep its prompt.
  2. `POST /agents/:id/eval-runs` and poll to the finish (baseline).
  3. `PUT /agents/:id {system_prompt: baseline + "\nAlso flag unused imports as suggestions."}`, run, and poll (changed).
  4. `PUT` the bad prompt from the spec, run, and poll (bad).
  5. `PUT` the baseline back.
  6. Record the three metric sets and `cost_usd`. **Pass:** one metric of the bad run is ≥ 20 points from baseline
     in the predicted direction (expected: precision falls). On a miss, rerun once and record both (L6).
  7. Open Compare (baseline vs bad) and capture D1 with headless Chrome (client INSIGHTS 2026-11-22).

  Then the UI checks against mockups 1–6, a keyboard-only pass, and the D2 video (human).
- **Final gates:**
  - `security-reviewer` (required by the spec's Non-functional · Security row), run with `architecture-reviewer`
    (≤ 2 fix rounds);
  - then `plan-verifier` against this table.

## Phase 2 — cost cap, run timeout, change lists, callout (follow-up on the same branch)

Waves: **W5** P1 ∥ P3 → **W6** P2. The same execution brief and wave gate apply.

- **P1 — Run limits: $1.00 cost cap and 15-minute run timeout (server)**
  - **Satisfies:** EP-AC25, EP-AC26
  - **Action:**
    - In `run-service.ts`, before a worker takes a case: when the accumulated known cost is ≥ `RUN_COST_CAP_USD`,
      every unstarted case becomes `erroredCase(…, 'budget_exceeded')`. An unknown cost does not count. When
      `now − started ≥ RUN_TIMEOUT_MS`, the remaining cases become `run_timeout`.
    - Add `EvalRunStore.finishStale(workspaceId, agentId, olderThan: Date)` to `ports.ts`, the repository and the
      fakes. It marks each `running` row older than 15 min as finished: the snapshot cases without a result become
      `run_timeout`, and the metrics are computed with the domain.
    - Wire it into `report-service.listRuns`/`getRun`/`dashboard` and `run-service.start` through a
      `reconcileStale(ws, agentId)` dep injected in `wiring.ts`. It covers runs orphaned by an API restart.
  - **Owned paths:** `server/src/modules/eval/application/run-service.ts`, `…/application/report-service.ts`, `…/ports.ts`, `…/repository.ts`, `…/wiring.ts`, `server/test/helpers/eval-fakes.ts`, `server/test/eval-limits.test.ts`, `server/test/eval-limits.it.test.ts`, `server/package.json` (append both files to `verify:l06`)
  - **Depends-on:** T7 · **Risk:** medium
  - **Acceptance:** `cd server && pnpm exec vitest run test/eval-limits.test.ts test/eval-limits.it.test.ts` passes with:
    - "known cost reaching $1.00 starts no further case; unstarted cases are errored budget_exceeded (EP-AC25)"
    - "an unknown cost does not count toward the cap"
    - "a run still running 15 min after start (fake clock) is finished on the next read of the agent's runs, with unfinished cases run_timeout (EP-AC26)"
    - "a run orphaned by a restart (new service instance) is finished on the next read (EP-AC26)"

    `pnpm verify:l06` passes.

- **P2 — Callout rule and comparison change lists (server)**
  - **Satisfies:** EP-AC30 (rule), EP-AC27 (unit)
  - **Action:** add `domain/callout.ts` with `computeCallout(runsNewestFirst)`. It compares the two latest finished
    runs, picks the metric with the largest absolute delta (ties: recall, then precision, then citation), returns
    null when every |delta| < 1 pt, and lists ≤ 5 transitions of common cases whose outcome changed.
    `report-service.listRuns` fills `callout`. Extend the comparison tests for different datasets and configs.
    Reference: `git show "upstream/full-functionality:server/src/modules/eval/callout.ts"`.
  - **Owned paths:** `server/src/modules/eval/domain/callout.ts`, `…/domain/comparison.ts` (fixes only), `…/application/report-service.ts`, `server/test/eval-callout.test.ts`, `server/package.json` (append to `verify:l06`)
  - **Depends-on:** P1 (it shares `report-service.ts` and `package.json`) · **Risk:** low
  - **Acceptance:** `cd server && pnpm exec vitest run test/eval-callout.test.ts` passes with:
    - "callout names the metric with the largest absolute delta, both versions and the points; ties go recall → precision → citation (EP-AC30)"
    - "callout is null with < 2 finished runs or every |delta| < 1 pt; it names only cases whose outcome changed (EP-AC30)"
    - "comparison lists added, removed and changed cases and the provider, model, strategy and skill changes when datasets or configs differ (EP-AC27)"

    `pnpm verify:l06` passes.

- **P3 — Callout banner and Compare change lists (client)**
  - **Satisfies:** EP-AC30 (UI), EP-AC27 (UI)
  - **Action:** add `CalloutBanner.tsx` on the agent eval page (metric, ▲/▼, points, "v{base} → v{head}", the named
    cases). In `CompareModal`, add a warning section when `same_dataset` is false or `config_diff` has changes; it
    lists the added, removed and changed cases, the provider, model, strategy and skill changes, and the outcome
    transitions. Add any new keys to `eval.json`; this task owns the file in W5.
  - **Owned paths:** `client/src/app/eval/agents/[agentId]/_components/**`, `client/messages/en/eval.json`
  - **Depends-on:** T11 · **Risk:** low
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/eval/agents"` passes with:
    - "callout shows metric, direction, points and both versions, and names only changed cases (EP-AC30)"
    - "Compare of runs on different datasets or configs lists the case, config and outcome changes (EP-AC27)"

    `pnpm typecheck` passes.

## Phase 3 — Run case, case editor, skill evals (after the PR review, same branch)

The PR review found that mockups 5–7 were only half built: the "Turn into eval case" modal had no Run case, the
agent Evals tab had no Run all evals or New eval case, and the Skill Editor had no Evals tab. The spec moved them out
of Non-goals (EP-AC34…EP-AC47, decisions A15–A20). Waves: **W7** Q1 → **W8** Q2 ∥ Q5 → **W9** Q3 ∥ Q4 → **W10** Q6.
The same execution brief, forbidden-operations list and wave gate apply.

- **Q1 — Contracts and schema (main session)**
  - **Satisfies:** EP-AC19 (kept), EP-AC39, EP-AC42, EP-AC43
  - **Action:**
    - In `server/src/vendor/shared/contracts/eval.ts` add `EvalCaseInputDraft`, `EvalManualCaseCreate`,
      `EvalRunAgentChoice`, `EvalCaseDraft`, `EvalFindingCaseDraft`, `EvalCaseLastResult`, `EvalCaseRun`.
      Change `EvalFrozenInput.files` to 1..20, `EvalCaseSummary.agent_id` to nullable plus `skill_id`, and
      `EvalCasePatch` to accept `input`. Copy the file byte for byte to the client.
    - In `server/src/db/schema/eval.ts`: `eval_cases.agent_id` nullable, new `skill_id` and the check
      `eval_cases_one_owner_ck`; `eval_runs.skill_id` and `kind` ('suite' | 'case', default 'suite'); two indexes.
      `pnpm db:generate` → `0016_*.sql` (additive: DROP NOT NULL, ADD COLUMN with default, indexes, check). Review the
      SQL, then `pnpm db:migrate` on the dev DB.
  - **Owned paths:** both `vendor/shared/contracts/eval.ts`, `server/src/db/schema/eval.ts`, new files in `server/src/db/migrations/`
  - **Depends-on:** P1–P3 · **Risk:** medium (the client copy must stay identical)
  - **Acceptance:** `diff -r server/src/vendor/shared client/src/vendor/shared` is empty; `eval-contract.test.ts`
    passes; `pnpm typecheck` in server shows only the errors Q2 fixes.

- **Q2 — Owners, manual input, single-case runs, skill runs (server)**
  - **Satisfies:** EP-AC34, EP-AC35, EP-AC38, EP-AC39, EP-AC40, EP-AC42, EP-AC43, EP-AC44
  - **Action:**
    - Domain: `domain/owner.ts` (`toOwner`, `skillRunConfig`, `defaultSkillAgent`), `domain/manual-input.ts`
      (`normalizeDiff`, `filesInDiff`, `buildManualInput`), `domain/last-result.ts` (`latestResults`). Constants:
      `MAX_CASE_FILES`, `CASE_RUNS_IN_FLIGHT_PER_AGENT`, `CASE_RUN_RATE_PER_MINUTE`, `CASE_RUN_LOOKBACK`, `DRAFT_CASE_ID`.
    - Ports: `EvalOwner` / `EvalOwnerRef` (a bare string stays an agent id, so the agent routes and their tests keep
      their signatures), `EvalSkill` + `EvalSkillSource`, `EvalDraftSource`, `NewEvalCaseRun`, `StoredCaseRunResult`;
      store methods take an owner; `EvalRunStore.insertCaseRun` and `latestCaseRuns`; owner reads list only `suite` runs.
    - Stores: owner scopes in `repository.ts` (an agent's own runs are `skill_id IS NULL`; `hasRunning` and the unique
      index stay per executing agent, A20); `infrastructure/skill-source.ts` over `c.skillStore`.
    - Services: `EvalCaseService.createManual`, owner-aware `list` (latest outcome = newer of suite result and case
      run), `update` with `input` (422 `input_frozen` for finding cases), `manualDraft` / `findingDraft`.
      `EvalRunService.startSkill`, `runSavedCase`, `runDraft`, `runFindingDraft` — the single-case paths reuse
      `runCase` (executor), the frozen snapshot, and the config snapshot; a saved case's run is one `insertCaseRun`;
      at most 3 in flight per executing agent (429). `EvalReportService` reads per owner; skills get no callout;
      compare refuses `case` runs.
    - Routes: the 14 Phase 3 routes in the spec's Calls table; single-case runs rate limited 10/min.
  - **Owned paths:** `server/src/modules/eval/**`, `server/test/helpers/eval-fakes.ts`, `server/test/eval-*.test.ts`
  - **Depends-on:** Q1 · **Risk:** medium
  - **Acceptance:** `cd server && pnpm typecheck && pnpm arch:check` clean; `pnpm exec vitest run
    test/eval-manual-input.test.ts test/eval-case-runs.test.ts test/eval-route.test.ts` passes with:
    - "runs the preview draft once against the producing agent and stores neither a case nor a run" (EP-AC34)
    - "stores a case run that becomes the case latest outcome and never enters the history" (EP-AC35, EP-AC43)
    - "rejects a diff with … naming input.diff" and "validates case-editor bodies with the shared Zod shapes" (EP-AC38)
    - "stores a manual case under its owner with source null and the normalised input" (EP-AC39)
    - "keeps a finding case input frozen; a manual input may change and gives a new dataset version" (EP-AC40)
    - "a skill suite runs with the chosen agent and only the skill under test, stored under the skill" (EP-AC42)
    - "agent history, skill history and the dashboard each see only their own suite runs" (EP-AC43)
    - "at most 3 single-case runs of one agent are in flight; the 4th is a 429" and the missing-key test (EP-AC44)

- **Q5 — Store and HTTP integration (server)**
  - **Satisfies:** EP-AC35, EP-AC39, EP-AC42, EP-AC43, EP-AC47
  - **Action:** `test/eval-owners.it.test.ts` (owner scopes, the check constraint, `case` runs never listed, a skill
    suite blocks its agent) and `test/eval-case-runs.it.test.ts` (the Phase 3 routes over HTTP with `MockLLMProvider`).
    Append the four new test files to `verify:l06`.
  - **Owned paths:** the two `.it.test.ts` files, `server/package.json` (`verify:l06` only)
  - **Depends-on:** Q1 (runs with Q2) · **Risk:** low
  - **Acceptance:** `cd server && pnpm verify:l06` passes with no model call.

- **Q3 — Case editor, run banner, Run case in the preview (client)**
  - **Satisfies:** EP-AC34, EP-AC37, EP-AC45 (UI)
  - **Action:** data layer (owner-generic queries and mutations: manual create, saved and draft runs, finding draft
    run, skill cases and runs); shared `EvalCaseRunBanner` ("Last run passed · expected ≥ 1 finding at file:lines,
    got N · 1.8s · $0.02", running and error states) and `EvalCaseEditorModal` (mockup 6: Name, Diff · Files · PR meta,
    expectation controls synced with the JSON, "valid JSON", Finding skeleton, Run on save, Cancel · Run case · Save);
    the "Turn into eval case" preview gets Run case and the banner.
  - **Owned paths:** `client/src/components/Eval*/**`, `client/src/components/ExpectationJsonField/**`,
    `client/src/components/FrozenInputTabs/**`, `client/src/lib/queries/eval*.ts`, `client/src/lib/hooks/use*Eval*.ts`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/EvalCasePreviewModal/**`, `client/messages/en/eval.json`
  - **Depends-on:** Q1 · **Risk:** medium
  - **Acceptance:** `cd client && pnpm typecheck && pnpm lint && pnpm test` pass, with component tests for Run case in
    the preview (result, running, error, nothing saved) and the editor (New → POST, Edit → PATCH, skeleton, sync).

- **Q4 — Agent Evals tab and Skill Editor Evals tab (client)**
  - **Satisfies:** EP-AC36, EP-AC41, EP-AC45, EP-AC46
  - **Action:** the agent tab gets "Eval cases · N / M passing", Run all evals, New eval case and the shared row with
    run / edit / delete; the Skill Editor gets an `evals` tab (agent picker, the same panel) and a "Run on evals"
    header action.
  - **Owned paths:** `client/src/app/agents/[id]/_components/EvalsTab/**`, `client/src/app/skills/**`,
    `client/messages/en/skills.json`
  - **Depends-on:** Q3 (runs with it when one implementer owns both) · **Risk:** low
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/agents" "src/app/skills"` passes; `pnpm lint` 0 errors.

- **Q6 — Live check and screenshots (main session)**
  - **Satisfies:** EP-AC34, EP-AC36, EP-AC46 (UI checks vs mockups 5–7)
  - **Action:** after the server files settle, at most one real single-case run and one real Run all evals; headless
    Chrome (CDP) screenshots of the preview with a Run case result, the agent Evals tab and the skill Evals tab.
  - **Depends-on:** Q2–Q5 · **Risk:** low

## AC coverage
| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| EP-AC1 | Must | client component test + UI check (mockup 1) | T9 | `FindingCard.test.tsx` › "Turn into eval case shows after Dismiss…"; V2 UI check |
| EP-AC2 | Must | integration (preview writes 0 rows) + client test + UI check (mockup 6) | T3, T5, T7, T9 | `eval-case-service.test.ts` › "preview of an accepted finding…writes nothing"; `eval.it.test.ts` › "preview writes 0 rows…"; `EvalCasePreviewModal.test.tsx` › "an accepted finding opens a preview…"; V2 UI check |
| EP-AC3 | Must | integration; case complete after PR and review deleted | T2, T4, T5, T7 | `eval.it.test.ts` › "…the case is complete after its PR and review are deleted"; `eval-store.it.test.ts` › "a case keeps its frozen input…" |
| EP-AC4 | Must | integration + client test (Save disabled until confirmed) | T5, T7, T9 | `eval.it.test.ts` › "must_not_flag without confirmation → 422…"; `EvalCasePreviewModal.test.tsx` › "a dismissed finding shows a Draft must_not_flag…" |
| EP-AC5 | Must | `verify:l06` validator unit tests + integration; client invalid JSON / field error | T3, T5, T7, T8, T9 | `eval-domain.test.ts` › "validator rejects…"; `eval-case-service.test.ts` › "…422 invalid_expectation…"; `eval.it.test.ts` › "an expectation that touches no changed line → 422…"; `ExpectationJsonField.test.tsx`; `EvalCasePreviewModal.test.tsx` › "invalid JSON or a range…" |
| EP-AC6 | Must | `verify:l06` fixtures test + seed twice | T2, T5, V0 | `eval-fixtures.test.ts` › "the curated set has ≥ 8 cases…"; `eval-seed.it.test.ts` › "seed twice keeps exactly 8…"; V0 count after each seed |
| EP-AC7 | Must | client component test + UI check (mockup 5) | T10 | `EvalsTab.test.tsx` › "lists cases with name, type…'N/M passing'"; V2 UI check |
| EP-AC8 | Must | integration with mock LLM (one review per case) | T6, T7 | `eval-run-service.test.ts` › "start answers a running summary…"; `eval.it.test.ts` › "POST run → 202 running; the mock LLM is called once per case…" |
| EP-AC9 | Must | `verify:l06` service test with fake ports | T6 | `eval-run-service.test.ts` › "an expectation edit, a prompt edit and an added or deleted case after start…" |
| EP-AC10 | Must | unit test (sentinels; no extra sections) | T6 | `eval-executor.test.ts` › "model input holds only…", "no '## Repo skeleton'…" |
| EP-AC11 | Must | integration (GET run detail) | T4, T6, T7 | `eval-run-service.test.ts` › "a finished run stores…"; `eval.it.test.ts` › "…GET detail has dataset version, config snapshot…" |
| EP-AC12 | Must | `verify:l06` unit tests (M1 cases) | T3 | `eval-domain.test.ts` › three "M1 / must_find / must_not_flag" tests |
| EP-AC13 | Must | `verify:l06` unit tests incl. violated must_not_flag + nulls | T3 | `eval-domain.test.ts` › three metrics tests |
| EP-AC14 | Must | `verify:l06` spy-provider test + integration (GETs → 0 calls) | T3, T5, T6, T7 | `eval-report-service.test.ts` › "every case and report read leaves SpyLlm at 0 calls"; `eval-sensitivity.test.ts` › "scoring, metrics and deltas make 0 LLM calls…"; `eval.it.test.ts` › "every eval GET makes 0 mock-LLM calls" |
| EP-AC15 | Must | client component test + UI check (mockup 5) | T8, T10 | `EvalMetricTiles.test.tsx` › "tiles show recall, precision…"; `EvalsTab.test.tsx` › "tiles show the latest finished run…" |
| EP-AC16 | Must | client component test + UI check (mockup 3 table) | T11 | `RunHistoryTable.test.tsx` › "lists runs newest first…" |
| EP-AC17 | Must | integration (compare) + client test + screenshot D1 | T3, T5, T7, T11, V2 | `eval-domain.test.ts` › "diffLines…", "deltas are differences…"; `eval-report-service.test.ts` › "compare returns deltas…"; `eval.it.test.ts` › "compare two finished runs…"; `CompareModal.test.tsx` › "Compare shows base → head…"; D1 screenshot |
| EP-AC18 | Must | `verify:l06` scripted-provider test + live run | T6, V2 | `eval-sensitivity.test.ts` › "scripted provider on the curated set…≥ 20 points…"; V2 live run of the three prompts |
| EP-AC19 | Must | `verify:l06` byte comparison + 3 typechecks | T1 | `eval-contract.test.ts` › "server and client copies…byte-identical"; T1 typecheck commands |
| EP-AC20 | Must | command output | T7, V1 | `server/package.json` `verify:l06`; `eval.it.test.ts` › "migrations apply and every eval GET answers 200"; V1 output |
| EP-AC21 | Should | integration + client test | T4, T5, T7, T9 | `eval.it.test.ts` › "saving the same finding twice → 409…"; `eval-case-service.test.ts` › "preview names an existing case…"; `EvalCasePreviewModal.test.tsx` › "an existing case is named and linked…" |
| EP-AC22 | Should | integration test per reason | T3, T4, T5, T7, T9 | `eval.it.test.ts` › "preview 422 for untriaged, agentless, no-diff and > 64 KB…"; `eval-case-service.test.ts` › "preview answers 422…"; `EvalCasePreviewModal.test.tsx` › "a 422 preview reason is shown inline…" |
| EP-AC23 | Should | integration: 1 of 3 fails; all fail | T6, T7 | `eval-run-service.test.ts` › "1 of 3 cases fails…; all fail → failed…"; `eval.it.test.ts` › "1 of 3 cases fails → completed…" |
| EP-AC24 | Should | integration tests | T6, T7 | `eval-run-service.test.ts` › "no cases → 422, a running run → 409, no API key → 500…"; `eval.it.test.ts` › same three |
| EP-AC25 | Should | integration with a priced mock | P1 (Phase 2) | `eval-limits.test.ts` / `eval-limits.it.test.ts` › "known cost reaching $1.00…" |
| EP-AC26 | Should | integration with a fake clock | P1 (Phase 2) | `eval-limits.test.ts` › "a run still running 15 min…", "…orphaned by a restart…" |
| EP-AC27 | Should | unit (comparison) + client test | T3 (computed), P2, P3 (Phase 2) | `eval-callout.test.ts` › "comparison lists added, removed and changed cases…"; `CompareModal.test.tsx` › "Compare of runs on different datasets…" |
| EP-AC28 | Should | client component test + UI check (mockup 2) | T12 | `nav.test.ts` › "Eval Dashboard sits in the Skills/Conventions nav group…"; `EvalDashboardView.test.tsx` › "lists every agent…" |
| EP-AC29 | Should | client component test + UI check (mockup 3) | T11, T12 | `EvalAgentView.test.tsx` › "shows tiles with deltas, a trend…"; `EvalDashboardView.test.tsx` › "an agent card links to /eval/agents/<id>" |
| EP-AC30 | Should | `verify:l06` rule unit test + client test | P2, P3 (Phase 2) | `eval-callout.test.ts` › two callout tests; `CalloutBanner.test.tsx` |
| EP-AC31 | Should | client component test + UI check | T8, T10, T11 | `evalQueries.test.ts` › "…poll every 2 s while a run is running…"; `EvalsTab.test.tsx` › "Run evals shows done/total progress…" |
| EP-AC32 | Should | client component test | T8, T10, T11, T12 | `EvalMetricTiles.test.tsx` › "no finished run → …"; `EvalsTab.test.tsx` › "no cases → empty state…"; `EvalAgentView.test.tsx` › "an agent with no runs…"; `EvalDashboardView.test.tsx` › "an agent without runs…" |
| EP-AC33 | Should | integration test | T4, T5, T7 | `eval.it.test.ts` › "another workspace's finding, agent, case and run → 404"; `eval-store.it.test.ts` › "another workspace's case and run…"; `eval-case-service.test.ts` › "…→ 404, nothing changes" |
| EP-AC34 | Must | service + route + client test + screenshot | Q2, Q3, Q6 | `eval-case-runs.test.ts` › "runs the preview draft once…stores neither a case nor a run"; `eval-case-runs.it.test.ts` › "Run case on a … draft…stores nothing"; `EvalCasePreviewModal.test.tsx` Run case tests |
| EP-AC35 | Must | service + store it + client test | Q2, Q5, Q4 | `eval-case-runs.test.ts` › "stores a case run that becomes the case latest outcome…", "runs from a frozen snapshot…"; `eval-owners.it.test.ts` › "a case run feeds latestCaseRuns…"; row run test in `EvalsTab.test.tsx` |
| EP-AC36 | Must | client test + screenshot | Q4, Q6 | `EvalsTab.test.tsx` (Run all evals, N / M passing, New eval case) |
| EP-AC37 | Must | client tests + screenshot | Q3 | `EvalCaseEditorModal.test.tsx` |
| EP-AC38 | Must | domain + service + route | Q2 | `eval-manual-input.test.ts` › "rejects a diff with …"; `eval-case-runs.test.ts` › "an unusable pasted diff is a 422…"; `eval-route.test.ts` › "validates case-editor bodies…" |
| EP-AC39 | Must | service + store it | Q2, Q5 | `eval-case-runs.test.ts` › "stores a manual case under its owner…", "counts against the owner 50-case cap…"; `eval-owners.it.test.ts` |
| EP-AC40 | Must | service | Q2 | `eval-case-runs.test.ts` › "keeps a finding case input frozen…", "rejects a new input that no longer fits…" |
| EP-AC41 | Must | client test + screenshots | Q4 | shared row tests in `EvalsTab.test.tsx` and the skill tab test |
| EP-AC42 | Must | service | Q2, Q5 | `eval-case-runs.test.ts` › "a skill suite runs with the chosen agent and only the skill under test…", "defaults to the agent…", "no enabled agent → 422 no_agent…"; `eval-case-runs.it.test.ts` › "skill cases run with the chosen agent…" |
| EP-AC43 | Must | service + store it | Q2, Q5 | `eval-case-runs.test.ts` › "agent history, skill history and the dashboard each see only their own suite runs"; `eval-owners.it.test.ts` |
| EP-AC44 | Should | service + route | Q2 | `eval-case-runs.test.ts` › "at most 3 single-case runs…429", "a provider without an API key…500 config_error" |
| EP-AC45 | Should | client test | Q3, Q4 | Run on save test in `EvalCaseEditorModal.test.tsx` |
| EP-AC46 | Should | client tests + screenshot | Q4, Q6 | skill Evals tab and header "Run on evals" tests |
| EP-AC47 | Must | command output | Q5 | `pnpm verify:l06` |

Phase 3 ACs (EP-AC34…EP-AC47) map to Q1–Q6. Uncovered ACs: none. Every Phase 1 AC (EP-AC1…AC24, AC28, AC29, AC31…AC33) is covered by a Phase 1 task. EP-AC25,
AC26, AC27 and AC30 are covered by Phase 2 tasks P1–P3, as the spec's Delivery phases set out. Delivery checks
D1–D5 are in V0–V2.

## Execution brief (multi-agent only)
Every parallel implementer prompt must include:
- its task block verbatim, and the Owned paths of every task running in the same wave (hands off);
- the HOW decisions and Feasibility notes above, by reference (`docs/plans/eval-pipeline.md`);
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`; `biome --write` / formatters on wide globs (format only
  owned files); lockfile edits; `pnpm db:migrate` / `db:seed` against the shared dev DB; `docker compose down -v`.
  See root `INSIGHTS.md`, 2026-12-06: two parallel implementers ran `git stash` in the shared checkout and hid each
  other's edits;
- frozen files in Waves 2–3: `server/src/modules/eval/ports.ts`, `server/src/modules/eval/domain/*`,
  `server/test/helpers/eval-fakes.ts`, `client/messages/en/eval.json`, and both `vendor/shared` copies. A needed
  change is **reported**, never made. The main session applies it between waves;
- shared single-line touchpoints (`server/src/modules/index.ts`, `server/package.json`) get an append of the
  stated lines only, never reformatting;
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- a server implementer may see the onion PostToolUse hook block an edit. Fix the import direction; never extend the
  depcruise baseline;
- after the parallel run, the main session checks `git stash list` and `git status` before committing, then stages
  each task's Owned paths explicitly.

## Testing strategy
- **Wave gate (main session, after every wave):**
  - `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts'`;
  - `cd client && pnpm typecheck && pnpm test`;
  - after W1 also `cd reviewer-core && npm run typecheck`;
  - `git stash list` (empty) and `git status` (only the wave's paths).

  `arch:check` may print the known type-only `no-circular` warning for wiring/container (server INSIGHTS
  2026-11-29); it does not fail the gate.
- **Server unit (no Docker):** `cd server && pnpm exec vitest run test/eval-contract.test.ts test/eval-domain.test.ts test/eval-fixtures.test.ts test/eval-case-service.test.ts test/eval-report-service.test.ts test/eval-run-service.test.ts test/eval-executor.test.ts test/eval-sensitivity.test.ts test/eval-infra.test.ts test/eval-route.test.ts`.
- **Server integration (Docker; skips without it):** `cd server && pnpm exec vitest run test/eval-seed.it.test.ts test/eval-store.it.test.ts test/eval.it.test.ts`.
- **One command:** `cd server && pnpm verify:l06` runs both sets with no model call (mock LLMs only, `MockSecretsProvider`).
- **Client:** `cd client && pnpm exec vitest run src/lib src/components/EvalMetricTiles src/components/ExpectationJsonField "src/app/repos/[repoId]/pulls/[number]/_components" "src/app/agents/[id]/_components/AgentEditor" src/app/eval src/vendor/ui/nav.test.ts`, then `pnpm typecheck`, then `pnpm exec biome lint <owned folders>`.
- **Contracts:** the T1 `diff` loop; reviewer-core `npm run typecheck`.
- **Live and UI (main session, V0–V2):**
  - dev DB migrate + seed twice;
  - the live Sensitivity run (≈ 3 runs × 8 cases ≈ $0.03 on `deepseek/deepseek-v4-flash`);
  - UI checks against mockups 1–6 and a keyboard-only pass;
  - the D1 screenshot;
  - p95 of eval GETs from the request log over 20 calls (≤ 300 ms).

## Risks & mitigations
- A port turns out wrong after W1 and three W2 tasks depend on it. → Ports are spelled out in T1 and frozen. W2
  implementers report gaps; the main session patches `ports.ts` and the fakes between waves. T7 (W3) absorbs any
  wiring fallout.
- `drizzle-kit generate` asks interactive rename questions. → Two-step drop/create (T2). The pre-check aborts if
  the tree is not in sync with the 0013 snapshot.
- Another branch merges a `0014` first. → Regenerate on top; never hand-renumber (server INSIGHTS 2026-11-29).
- The shared dev DB misses a migration and eval GETs answer 500. → V0 compares the migration counts before
  migrating (server INSIGHTS 2026-12-06).
- `next dev` 500s after the shared-contract edit. → `touch client/next.config.mjs` (client INSIGHTS 2026-12-06).
- The live Sensitivity run misses 20 pts because of model noise (L6, one sample). → Rerun once and record both; the
  mocked test is the deterministic proof. The bad prompt flags every changed line, so precision falls whenever any
  `must_not_flag` range is flagged.
- Phase 1 has no run timeout, so a restart mid-run leaves the agent locked with 409. → Live runs happen only when
  no wave edits the server. Phase 2 P1 follows promptly. In dev, the main session may close the row with one
  `UPDATE eval_runs SET status='failed', finished_at=now() WHERE status='running'`.
- Missing UI keys in `eval.json` during W3. → UI tasks report them; the main session adds them before committing
  the wave. P3 owns the file in Phase 2.
- 5 concurrent implementers in W3. → If the main session caps at 4, run T12 in W4 (see Wave schedule).
- Out of scope / Recommendations:
  - a deterministic e2e flow (`e2e/specs/`) for finding → case → run with a mock provider (spec Non-goal for now);
  - `doc-writer` updates the API map in `server/README.md` and the route map in `client/README.md` after merge;
  - a boot-time reaper for stale eval runs, like `ReviewService.reapStaleRuns` (`server/src/app.ts:79-86`), on top
    of P1's read-time reconcile.

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged (none; Phase 2 ACs map to P1–P3)
- [x] Every Must AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it (waves W1–W3 + V, Phase 2 W5–W6)
- [x] Dependencies form a DAG (no cycles): T1, T2, T3 → T4, T5, T6 → T7; T1 → T8 → T9, T10, T11, T12; T7 → P1 → P2; T11 → P3
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths (W1 T1/T2/T3; W2 T4/T5/T6/T8; W3 T7/T9/T10/T11/T12; W5 P1/P3); the execution brief is present
- [x] Every Acceptance is measurable (named tests + exact commands)
- [x] Shared-contract changes are an explicit early task that mirrors the client copy (T1)
