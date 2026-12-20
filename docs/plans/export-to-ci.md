# Implementation Plan: Export to CI and per-agent stats

| Field | Value |
|---|---|
| Status | Approved (2026-12-20, by the product owner) |
| Spec | `specs/export-to-ci.md` (Approved 2026-12-20, by the product owner; decisions Q1–Q25 incl. Q1-a and Q1-b) |
| Execution mode | multi-agent — chosen by the owner (relayed by the main session) on 2026-12-20: `/run-plan docs/plans/export-to-ci.md --with-tests --max-parallel 3` in the git worktree `../devdigest-ci`, in its own Claude Code session; 5 implementer tasks (DC-5), ≤ 3 at once, then one test-writer per touched package |
| Author | implementation-planner agent |
| Date | 2026-12-20 |

## Overview
A new server module `ci` exports an agent into a target repository: it builds the manifest, skill files,
`.devdigest/memory.jsonl`, the bundled runner and one CI file (GitHub Actions, CircleCI, Jenkins or a CLI script),
then opens or updates a pull request from `devdigest/ci` in one commit, or returns a zip. For GitHub Actions a pull-based
refresh downloads each completed run's `devdigest-result` artifact, binds it to the run, PR, head SHA and repository the
GitHub API reports, and stores an agent run with `source = 'ci'`, a trace and a `ci_runs` row. A second new module
`agent-stats` reads local and CI runs for the Stats tab and the Agent Performance page. `agent-runner/` (brought in
unmodified before the run) gains memory, a provenance-bound v2 artifact written on every outcome, wrapped PR text and
fail-closed errors. The client adds the CI tab with the Export wizard, the Stats tab, CI Runs, Agent Performance and the
agent-card stats line.

**Wave line:** `W1 T1 · W2 T2 ∥ T3 ∥ T4 · W3 T5`, then the test-writer pass, architecture review, plan-verifier, the
security review and the merge steps M1–M5.

## Feasibility notes & recommendations
- **CI-AC14** ("as untrusted data in the prompt's memory block"): today reviewer-core renders `memory` as a trusted
  bullet list (`reviewer-core/src/prompt.ts:155-156`, `:229-231`, `:260`). B must not touch reviewer-core; worktree A
  owns the untrusted wrapping of that section (`specs/multi-agent-review.md:382`). → The runner passes plain entry texts
  through `ReviewInput.memory` (`reviewer-core/src/review/run.ts:70-71`) and never pre-wraps them (a pre-wrap would be
  double-wrapped after A merges). The "untrusted" half of CI-AC14 is verified **after B is updated from A** (merge step
  M5). No WHAT change.
- **CI-AC16** for a run with no resolvable PR context: `provenance.repository`, `pr_number` and `head_sha` are required
  by the spec's artifact shape, so a runner started without them cannot write a valid artifact. The generated GitHub
  Actions workflow always supplies them, and the CircleCI / Jenkins / CLI wrappers skip non-PR builds before the runner
  starts (CI-AC38). → The runner exits non-zero with a log line and writes no artifact only in that case; every run whose
  context resolves writes one (missing key, invalid manifest, diff, LLM and GitHub errors included). No WHAT change;
  stated so the owner knows the single exception.
- **CI-AC20 / CI-AC29 / CI-AC36** (trace opens from CI Runs, CI-tab history and Run history): the trace drawer lives in
  the PR route today (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/RunTraceDrawer.tsx`), and
  a route may not import another route's `_components` (STR-1). Worktree A moves it to a shared location, and the spec
  wires B's links after the update (merge order step 4). → In the run the links set `?trace=<runId>` and a B-owned
  `RunTraceSlot` placeholder is mounted; merge step M4 renders A's drawer there and adds the CI provenance rows. The
  "opens the trace" parts of CI-AC20 and CI-AC29 are verified with CI-AC36, after M4.
- **CI-AC28** ("legend shows counts, not currency"): the kit `Donut` prints `valuePrefix` + `value.toFixed(2)`
  (`client/src/vendor/ui/charts/Donut.tsx:13`, `:48-49`), so `valuePrefix=""` would still show "48.00". → T4 adds an
  optional, backward-compatible `formatValue` prop. `Donut.tsx` is not in the spec's ownership table; only B touches it.
- **CI-AC19** ("auto-refresh on" indicator): `AutoTriggerStatus` hard-codes "Auto-review:" and the tooltip
  "Settings → Automatic Reviews" (`client/src/vendor/ui/AutoTriggerStatus.tsx`). → Not reused: the CI Runs header renders
  a dot plus the existing `ci.runs.autoRefresh` text.
- **YAML on the server**: the server declares no YAML library (`server/package.json`; `yaml` is only a transitive dep of
  `docker-compose`), yet the manifest must be written as YAML and CI-AC7 must parse edited YAML. Lockfile edits are
  forbidden to parallel implementers → pre-run step P2 adds `yaml` as a direct dependency.
- Rec (out of scope, A's module): `GET /runs/:id/trace` is not workspace-scoped (`server/src/modules/reviews/routes.ts:123-128`).
  CI traces inherit that gap; worth a follow-up in the reviews module.

## HOW decisions
- **Base-commit isolation (CI-AC11)**: the job checks out only `${{ github.event.pull_request.base.sha }}` with
  `persist-credentials: false`, and the runner reads the diff through the GitHub API. No PR-head code is ever on disk.
  The upstream reference (`b37f060`) checks out the head and restores `.devdigest/` from the base. Rejected: more steps,
  and PR code on disk next to the secret (default, not questioned).
- **Fork skip (CI-AC9)**: `if: github.event.pull_request.head.repo.full_name == github.repository`. Upstream's
  `head.repo.fork == false` is wrong when the target repository is itself a fork (default).
- **CI findings storage**: ≤ 50 finding summaries in a new `ci_runs.findings` jsonb plus per-severity count columns. No
  `reviews`/`findings` rows for CI: `reviews.pr_id` is NOT NULL (`server/src/db/schema/reviews.ts:14-16`) and CI runs are
  not linked to studio PRs (Q6) (default).
- **Repository id**: taken from the workflow-run listing (`repository.id`, `head_repository.id`), not from a separate
  "get repository" call, so Install stays ≤ 8 calls and refresh stays at 1 listing + 2 calls per new run (default; the
  spec lets the planner decide the port surface).
- **Idempotent ingest (CI-AC18)**: unique index `(workspace_id, github_run_id)` on `ci_runs`, and one store method that
  inserts `agent_runs` + `run_traces` + `ci_runs` in a single transaction with `ON CONFLICT DO NOTHING`; a conflict rolls
  the whole insert back. The refresh service also shares one in-flight promise per workspace. A separate UnitOfWork port
  was rejected: one store method is enough (default).
- **One installation per repository (Q1-b, Q2)**: unique index `(workspace_id, repo)` on `ci_installations`; a new
  `workspace_id` column scopes every read (default).
- **Studio paths**: `POST /agents/:id/export-ci` (preview · open_pr · zip), `GET /agents/:id/ci-installations`,
  `GET /ci/runs?days&agent&repo&status&source&limit`, `POST /ci/refresh`, `GET /agents/:id/stats?days=30`,
  `GET /agent-performance?days=7|30|90` (spec paths kept; `limit` added for the CI-tab history of 20).
- **Zip**: built on the server with `fflate` (already a server dependency). The client downloads it with a raw `fetch`
  inside its own mutations file, so the shared `client/src/lib/api.ts` is not edited (default).
- **Runner bundle**: read from `agent-runner/dist/` through a `RunnerBundleSource` port. Preview lists path and size
  only. A missing bundle refuses preview and install (spec edge case) (default).
- **Refresh triggers (CI-AC19)**: `POST /ci/refresh` is a mutation. CI Runs runs it on mount and every 60 s while
  `document.visibilityState === 'visible'`; the CI tab runs it once on mount (default).
- **Export preview** is a query keyed by (agent, repo, target, triggers, post_as), so a Configure change regenerates the
  CI file (Q16); a manual edit lives in wizard state and is sent as `ci_file_override` (default).
- **"Fail CI on" (CI-AC23)** reuses the existing `PUT /agents/:id` and `useUpdateAgent`; that route already bumps the
  agent version (`server/src/modules/agents/repository.ts:120-139`), which drives "Update available" (default).
- **Stats** read existing tables with SQL; no columns on `agent_runs` (`runs.ts` is off-limits). The accept rate counts
  findings of reviews with `reviews.agent_id = agent` created in the window, triaged = `accepted_at` or `dismissed_at`
  set. Weekly bars w1–w6 are the six UTC weeks (Monday start) ending with the current week. Top skills are parsed from
  `### Skill: <name> (` headings in `trace.prompt_assembly.skills` (`server/src/modules/reviews/run-executor.ts:229-231`);
  CI traces store the same heading lines (slugs, no bodies) (default).
- **Memory relevance in the runner (Q10)**: lexical overlap between the entry text and changed paths plus identifiers
  from the diff's added lines, then confidence, then `updated_at`; ≤ 10 entries and ≤ 2,000 estimated tokens
  (reviewer-core `estimateTokens`). No embeddings, no model call (default).
- **Module registration**: T1 registers both new modules in `server/src/modules/index.ts` with empty `routes.ts`
  stubs, wires both new Agent Editor tabs to stub components, and adds both nav items, so wave 2 runs three tasks on
  disjoint paths (default).
- **Setup docs link (Q17)**: `https://github.com/PolishchukViacheslav/dev-digest/blob/main/agent-runner/README.md#setup`;
  T5 writes the `## Setup` heading (default).
- **Pinned actions (CI-AC10)**, looked up on 2026-12-20 (lightweight tags → commit SHAs):
  `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1),
  `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` (v7.2.0),
  `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2).

## Affected modules & contracts
- `server` — new modules `ci` and `agent-stats`; GitHub port, Octokit adapter and mock additions; `ci_installations` and
  `ci_runs` columns + one migration; registry lines.
- `agent-runner` — memory, artifact v2, PR context and provenance, wrapped PR title, fail-closed errors, docs.
- `client` — CI tab + Export wizard, CI Runs page, Stats tab, Agent Performance page, agent-card line, nav, data layer.
- `reviewer-core` — consumed unchanged (typechecked only).
- Contracts (`@devdigest/shared`, server source + client copy, mirrored in T1):
  - `eval-ci.ts` (owner B): new `CiSlug`, `CiTrigger`, `CiPostAs`, `CiExportAction`, `CiFileKind`, `CiInstallationStatus`,
    `CiErrorKind`, `CiVerdict`, `CiMemoryEntry`, `CiArtifactFinding`, `CiArtifactMemory`, `CiArtifactLogLine`,
    `CiRefreshResult`; changed `AgentManifest` (+`manifest_version`, slug-checked `skills`), `CiExportInput`, `CiFile`,
    `CiInstallation`, `CiExport`, `CiRunStatus` (drops the unused `running`, Q12), `CiRun`, `CiResultArtifact` (v2).
  - `observability.ts` AgentStats block (owner B): `AgentStats` additions, new `AgentRunRow`, `AgentPerformance`,
    `AgentPerfRow`.
  - `trace.ts` (shared by field): `RunTrace.config` + `commit_sha`, `config_sha`, `runner_version`, `dependencies`,
    `repository`, `actions_run_url` (all nullish).
  - `adapters.ts` GitHub port (owner B): `listWorkflowRuns`, `listRunArtifacts`, `downloadArtifact`,
    `getPullRequestState`, `CommitFilesPayload.resetToBase`.
  - No consumer of these contracts exists today (`git grep` over server, client, reviewer-core, mcp-server, e2e), so the
    changes break nothing except the upstream `agent-runner/src/artifact.ts`, which T5 rewrites.

## Architecture changes
- `server/src/modules/ci/` (onion): `constants.ts` + `domain/*` (pure: slug, manifest, memory export, CI-file
  generators, YAML check, zip, artifact verification, ingest record, installation view) → `ports.ts` →
  `application/{export,refresh,query}.service.ts` → `repository.ts` + `mapper.ts` + `infrastructure/{runner-bundle,shell-check,agent-source}.ts`
  → `wiring.ts` → `routes.ts`.
- `server/src/modules/agent-stats/` (onion): `domain.ts` (pure maths) → `ports.ts` → `service.ts` → `repository.ts`
  (SQL) → `wiring.ts` → `routes.ts`.
- `server/src/adapters/github/octokit.ts` + `server/src/adapters/mocks.ts`: four new GitHub methods; `commitFiles`
  learns `resetToBase`.
- `agent-runner/src/`: new `memory.ts`, `log.ts`, `version.ts`; changed `context.ts`, `run.ts`, `artifact.ts`,
  `skills.ts`, `github.ts`, `index.ts`.
- Client: queries `ciQueries.ts`, `ciMutations.ts`, `agentStatsQueries.ts` + one hook per file; routes `/ci-runs`,
  `/agent-performance`; Agent Editor tabs `CiTab/`, `StatsTab/`; shared components `CiRunsTable/`, `AcceptRate/`,
  `RunTraceSlot/`; helper `client/src/lib/traceLink.ts`.

```mermaid
flowchart LR
  subgraph Client["client :3200"]
    UI1["CiTab + ExportWizard / CI Runs"] --> Q1["ciQueries / ciMutations"]
    UI2["StatsTab / Agent Performance / AgentCard"] --> Q2["agentStatsQueries"]
  end
  subgraph Server["server :3201"]
    R1["ci/routes.ts"] --> S1["export / refresh / query services"]
    S1 --> D1["ci/domain (pure)"]
    S1 --> P1["ports: CiStore, AgentSource, RunnerBundle, ShellCheck, GitHub"]
    R2["agent-stats/routes.ts"] --> S2["AgentStatsService"] --> P2["StatsStore (SQL)"]
  end
  Q1 -->|HTTP| R1
  Q2 -->|HTTP| R2
  P1 -->|"one commit + PR; list runs, download artifact"| GH["GitHub API"]
  P1 --> DB[("Postgres devdigest_ci")]
  P2 --> DB
  P1 -->|read| DIST["agent-runner/dist"]
  GH --> JOB["Actions job: base-commit .devdigest/runner"] -->|"review, artifact"| GH
```

## Pre-run steps (main session, before `/run-plan`)
- **P1** (given, not planned here): `agent-runner/` brought in unmodified as its own commit; its upstream typecheck and
  tests pass (DC-3).
- **P2** `cd server && pnpm add yaml@^2.9.1` (already in the lockfile as a transitive dep) → commit
  `build(server): add yaml for CI manifest export` (package.json + pnpm-lock.yaml only).
- **P3** Real installs in the worktree, no symlinked `node_modules` (root INSIGHTS 2026-11-29: symlinks break the
  dependency-cruiser baseline): `cd reviewer-core && npm ci`, `cd server && pnpm install --frozen-lockfile`,
  `cd client && pnpm install --frozen-lockfile`, `cd agent-runner && pnpm install --frozen-lockfile`.
- **P4** `cd agent-runner && pnpm build` once, so `agent-runner/dist/` exists for T2's preview checks in W2 (after T1 the
  upstream runner no longer typechecks until T5; `dist/` is gitignored).
- **P5** `devdigest_ci` is at migration 0016 and `ci_installations` / `ci_runs` are empty:
  `docker exec devdigest-postgres psql -U devdigest -d devdigest_ci -tAc "select (select count(*) from ci_installations),(select count(*) from ci_runs),(select count(*) from drizzle.__drizzle_migrations)"`
  → `0|0|17`. T1 adds NOT NULL columns without defaults, which needs empty tables.

## Phased tasks

### Phase 1 — Foundation   (runs: sequential, W1: T1)
- **T1 — Contracts, CI tables, GitHub port, module and UI scaffolding**
  - **Satisfies:** CI-AC8, CI-AC34 | support (T2–T5 compile against these contracts, ports and stubs)
  - **Action:**
    1. `eval-ci.ts` (server): add `CiSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/)`; `AgentManifest.skills` =
       `z.array(CiSlug).nullish().transform(v => v ?? [])`, `manifest_version: z.number().int().min(1).optional()` (this
       stays the ONLY `AgentManifest` definition, CI-AC8). Replace `CiExportInput` with the spec shape: `repo` matching
       `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`, `target` default `gha`, `action: preview|open_pr|zip` default `preview`,
       `post_as` default `github_review`, `triggers: z.array(CiTrigger).min(1).default(['opened','synchronize'])`,
       `ci_file_override: z.string().max(65536).nullable().default(null)`; drop `base`. Replace `CiFile`, `CiInstallation`,
       `CiExport`, `CiRun`, `CiRunStatus` with the spec shapes; add `CiRefreshResult`, `CiMemoryEntry` (reuse
       `MemoryKind`, `MemorySource` from `knowledge.ts`; `scope: repo|global`; `content ≤ 2000`; `updated_at` ISO
       datetime) and `CiResultArtifact` v2 (`schema_version: z.literal(2)`; provenance + outcome exactly as the spec;
       `head_sha` 40-hex; `config_sha` 40-hex or null; findings ≤ 50 with title ≤ 200 (reuse `Severity` from
       `findings.ts`); `memory_pulled` ≤ 10 with text ≤ 500; `log` ≤ 200 × `RunLogLine` with msg ≤ 500; `provider` and
       `model` plain strings, which may be empty on a manifest failure; a `superRefine` requires `repository_id`, `run_id`
       and `run_attempt` when `ci_system = 'gha'`).
    2. `observability.ts` AgentStats block only: keep the existing `AgentStats` fields, add the spec fields, and add
       `AgentRunRow`, `AgentPerfRow`, `AgentPerformance`. Do not touch MultiAgentRun, AgentColumn, Conflict* or Curator*.
    3. `trace.ts`: add only the nullish `RunTrace.config` fields `commit_sha`, `config_sha`, `runner_version`,
       `dependencies: z.record(z.string())`, `repository`, `actions_run_url`. Do not touch `MemoryPulled`, `RunSummary`
       or any other field (A's).
    4. `adapters.ts` GitHub port: add `WorkflowRunMeta { id, run_attempt, head_sha, event, path, conclusion, repository_id,
       head_repository_id | null, pull_requests: { number }[], html_url, run_started_at, display_title }`,
       `RunArtifactMeta { id, name, size_in_bytes, expired }`; methods `listWorkflowRuns(repo, workflowFile,
       { createdSince })` (completed `pull_request` runs only; `[]` on 404, because the workflow does not exist until it
       first runs), `listRunArtifacts(repo, runId)`, `downloadArtifact(repo, artifactId, maxBytes)` (throws when the
       body exceeds `maxBytes`), `getPullRequestState(repo, n): 'open'|'closed'|'merged'`; `CommitFilesPayload.resetToBase?:
       boolean` (parent = base head, force-update the branch, Q21).
    5. Mirror the four shared files byte for byte into `client/src/vendor/shared/` (they are identical today).
    6. `server/src/adapters/github/octokit.ts`: implement the four methods with the file's `withRetry`/`withTimeout`
       pattern (`actions.listWorkflowRuns` with `workflow_id`, `event: 'pull_request'`, `status: 'completed'`,
       `created: '>=<iso>'`, `per_page: 50`; `actions.listWorkflowRunArtifacts`; `actions.downloadArtifact` with
       `archive_format: 'zip'`; `pulls.get` → `merged ? 'merged' : state`) and `resetToBase` in `commitFiles`.
       `server/src/adapters/mocks.ts`: `MockGitHubClient` gets the methods, backed by new `MockGitHubOptions` fixtures
       (`workflowRuns`, `artifacts`, `artifactZips`, `prStates`), and records `commitFiles` payloads and opened PRs.
    7. `server/src/db/schema/ci.ts`: `ci_installations` + `workspace_id` (uuid NOT NULL, FK workspaces, cascade),
       `status` (text enum `pr_open|active|pr_closed|manual`, NOT NULL, default `pr_open`), `manifest_path` (text NOT NULL),
       `manifest_version` (int NOT NULL), `ci_file_version` (text NOT NULL), `setup_pr_url` (text), `setup_pr_number` (int),
       `updated_at` (timestamptz NOT NULL default now); unique `(workspace_id, repo)`. `ci_runs` + `workspace_id` (uuid
       NOT NULL, FK cascade), `agent_run_id` (uuid NOT NULL, FK `agent_runs` cascade), `github_run_id`
       (`bigint({ mode: 'number' })` NOT NULL), `run_attempt` (int NOT NULL), `repo`, `head_sha` (text NOT NULL), `pr_title`
       (text NOT NULL default ''), `verdict`, `error_kind` (text), `gate_triggered` (boolean), `critical`, `warning`,
       `suggestion` (int NOT NULL default 0), `findings` (jsonb NOT NULL default `[]`); unique `(workspace_id,
       github_run_id)`, index `(workspace_id, ran_at)`. Keep every existing column (no drop or rename: drizzle-kit would
       prompt). Then `cd server && pnpm db:generate` → review the SQL → apply to `devdigest_ci` only.
    8. `server/src/modules/index.ts`: register `ci` and `agentStats`; create `server/src/modules/ci/routes.ts` and
       `server/src/modules/agent-stats/routes.ts` as empty default Fastify plugins (T2 and T4 replace them).
    9. Client scaffolding: `client/src/vendor/ui/nav.ts` adds a third section `GLOBAL`, after the two existing sections,
       with `{ key: 'agent-performance', label: 'Agent Performance', icon: 'Activity', href: '/agent-performance' }` and
       `{ key: 'ci-runs', label: 'CI Runs', icon: 'Workflow', href: '/ci-runs' }` (keys match `activeKeyFor`,
       `client/src/components/app-shell/helpers.ts:40-41`). `AgentEditor/constants.ts` appends
       `{ key: 'stats', labelKey: 'editor.tabs.stats', icon: 'Activity' }` and `{ key: 'ci', labelKey: 'editor.tabs.ci',
       icon: 'Workflow' }` (the keys already exist in `client/messages/en/agents.json:53-54`); `AgentEditor.tsx` renders
       `<StatsTab agentId={agent.id} />` and `<CiTab agent={agent} />` from stub files
       `_components/StatsTab/StatsTab.tsx` and `_components/CiTab/CiTab.tsx` (each returns `null`).
       `client/src/lib/traceLink.ts` exports `TRACE_PARAM = 'trace'` and `traceHref(pathname, search, runId)` (keeps
       the other params). `client/src/components/RunTraceSlot/RunTraceSlot.tsx` (`'use client'`) reads `?trace` and returns
       `null` until merge step M4.
  - **Module:** server (+ client mirror and scaffolding)
  - **Type:** backend
  - **Skills to use:** zod, onion-architecture, drizzle-orm-patterns, postgresql-table-design, typescript-expert,
    react-frontend-architecture
  - **Owned paths:** `server/src/vendor/shared/contracts/eval-ci.ts`, `server/src/vendor/shared/contracts/observability.ts`,
    `server/src/vendor/shared/contracts/trace.ts`, `server/src/vendor/shared/adapters.ts`,
    `client/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/observability.ts`,
    `client/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/adapters.ts`,
    `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`, `server/src/db/schema/ci.ts`,
    `server/src/db/migrations/0017_*.sql`, `server/src/db/migrations/meta/0017_snapshot.json`,
    `server/src/db/migrations/meta/_journal.json`, `server/src/modules/index.ts`, `server/src/modules/ci/routes.ts`,
    `server/src/modules/agent-stats/routes.ts`, `client/src/vendor/ui/nav.ts`,
    `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`,
    `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`,
    `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/CiTab.tsx`,
    `client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/StatsTab.tsx`,
    `client/src/components/RunTraceSlot/RunTraceSlot.tsx`, `client/src/lib/traceLink.ts`
  - **Depends-on:** none (pre-run steps P1–P5 done)
  - **Risk:** medium (migration on existing tables; four shared files)
  - **Known gotchas:** GitHub run ids exceed int32 → `bigint` with `mode: 'number'`. Migration numbers are per branch:
    this 0017 is regenerated as 0018 at merge (M2), never renumbered by hand (server INSIGHTS 2026-11-29). drizzle-kit
    prompts on a column rename or drop, so only add columns. `pnpm db:migrate` prints `reportDependentObjects` NOTICEs from
    0014; ignore them (server INSIGHTS 2026-12-13). Apply migrations only with
    `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci`. After a `vendor/shared` change with
    `next dev` up, `touch client/next.config.mjs` (client INSIGHTS 2026-12-06). Server tests are not in the server
    tsconfig, so run the unit suite as well as the typechecks (root INSIGHTS 2026-12-06). The upstream
    `agent-runner/src/artifact.ts` stops typechecking after this task; that is expected until T5. Upstream
    `0574487` put the CI columns on `runs.ts`; that file is off-limits here.
  - **Acceptance:** `pnpm --dir server typecheck` · `pnpm --dir client typecheck` · `npm --prefix reviewer-core run
    typecheck` · `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'` (existing suite green) ·
    `pnpm --dir server arch:check` · `pnpm --dir client lint` · `pnpm --dir client test` ·
    `diff -q server/src/vendor/shared/contracts/eval-ci.ts client/src/vendor/shared/contracts/eval-ci.ts` (same for
    observability.ts, trace.ts, adapters.ts) prints nothing · `git grep -nE "AgentManifest = z" -- server/src agent-runner`
    shows only `server/src/vendor/shared/contracts/eval-ci.ts` (CI-AC8) ·
    `cd server && DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci pnpm db:migrate` succeeds and
    `psql … -d devdigest_ci -c '\d ci_runs'` shows `github_run_id bigint` and the unique index. Main session after W1:
    sidebar on :3200 shows GLOBAL › Agent Performance (Activity) and CI Runs (Workflow) (CI-AC34; active state is checked
    after W2, when the pages exist).
  - **Commit (main session):** `feat(ci): CI export and agent stats contracts, CI tables and Actions port`

### Phase 2 — Server modules and client CI   (runs: parallel, W2: T2 ∥ T3 ∥ T4)
- **T2 — Server `ci` module: export, CI files, installations, refresh and ingest, CI runs**
  - **Satisfies:** CI-AC3, CI-AC4, CI-AC5, CI-AC6, CI-AC7, CI-AC8, CI-AC9, CI-AC10, CI-AC11, CI-AC15, CI-AC16, CI-AC17,
    CI-AC18, CI-AC19, CI-AC20, CI-AC21, CI-AC22, CI-AC23, CI-AC24, CI-AC36, CI-AC37, CI-AC38
  - **Action:**
    1. `constants.ts`: target file paths (gha `.github/workflows/devdigest-review.yml`, circle `.circleci/config.yml`,
       jenkins `Jenkinsfile`, cli `.devdigest/run-review.sh`), `.devdigest/{agents,skills,runner}/`,
       `.devdigest/memory.jsonl`, `CI_BRANCH = 'devdigest/ci'`, `SETUP_PR_TITLE = 'Add DevDigest CI review'`,
       `WORKFLOW_FILE = 'devdigest-review.yml'`, `ARTIFACT_NAME = 'devdigest-result'`, `RESULT_FILE =
       'devdigest-result.json'`, the three pinned actions (HOW decisions), `JOB_TIMEOUT_MINUTES = 10`, and the limits
       (memory 200 lines / 256 KB, CI file 64 KB, artifact zip 1 MB, unpacked 1 MB, artifact JSON 256 KB, runs list 200,
       runner bundle 5 MB).
    2. Pure domain under `domain/`: `slug.ts` (kebab ≤ 64 chars, fallback `agent`; skill slugs deduped with `-2`, `-3`),
       `manifest.ts` (build → `AgentManifest.parse` from `@devdigest/shared` → `yaml.stringify`; `manifest_version` =
       agent version; `ci_fail_on` = agent value), `memory-export.ts` (rows → `CiMemoryEntry.parse` per line, newest
       first, stop at 200 lines / 256 KB, `''` when none), `ci-files.ts` (four generators, below), `ci-file-check.ts`
       (YAML parse must give a mapping, for gha and circle), `zip.ts` (`fflate` `zipSync` for export; `unzipSync` that
       keeps only `devdigest-result.json` whose declared size is ≤ 1 MB, then checks the real length),
       `artifact-check.ts` (`verifyArtifact(raw, run, installation)` → `{ ok, artifact } | { ok: false, reason }`, reasons
       `invalid_json | unsupported_version | schema | not_gha | repo_mismatch | fork | pr_mismatch | sha_mismatch |
       run_mismatch | wrong_repo`; checks: JSON parse in try; `schema_version !== 2` → unsupported; `CiResultArtifact.safeParse`;
       `ci_system === 'gha'`; `repository_id === run.repository_id`; `run.head_repository_id === run.repository_id`;
       `run.pull_requests` contains `pr_number`; `head_sha === run.head_sha`; `run_id === run.id`; `repository` equals
       the installation repo, case-insensitively), `ingest-record.ts` (artifact + run + installation + agent name →
       `agent_runs` values with `source: 'ci'`, `ran_at = run.run_started_at`, status `done`/`failed`, `error =
       error_kind`; a `RunTrace` with `config.source 'ci'`, `version = String(manifest_version)`, `commit_sha = head_sha`,
       `config_sha`, `runner_version`, `dependencies`, `repository`, `actions_run_url = run.html_url`, stats, `memory_pulled`
       as `{ pr: null, text }`, `log` from the artifact, `prompt_assembly { system: '', user: '', skills: '### Skill: <slug>
       (ci)' lines }`; `ci_runs` values with `pr_title = run.display_title` cut to 256 chars, `github_url = run.html_url`,
       `source = 'gha'`), `installation.ts` (`ciFileVersion` = first 12 hex of SHA-256 from `node:crypto`; row → `CiInstallation`
       with `update_available = agent.version > manifest_version` and `runs_ingested = target === 'gha'`).
    3. CI files. **gha:** header comment; `on: pull_request: types: [<triggers>]` only; top-level `permissions:` exactly
       `contents: read` and `pull-requests: write`; `concurrency` per PR number with cancel-in-progress; job `review` named
       `DevDigest Review`, `if: github.event.pull_request.head.repo.full_name == github.repository`, `runs-on:
       ubuntu-latest`, `timeout-minutes: 10`; steps: checkout pinned with `ref: ${{ github.event.pull_request.base.sha }}`
       and `persist-credentials: false`; a fixed-script step that sets output `present` when
       `.devdigest/runner/index.js` exists, otherwise prints a `::notice::` that the setup PR must be merged first;
       setup-node pinned (`node-version: '22'`) and the run step, both `if: steps.<id>.outputs.present == 'true'`; the run
       step's `env:` is `OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}`, `GITHUB_TOKEN: ${{ github.token }}`,
       `PR_NUMBER: ${{ github.event.pull_request.number }}`, `DEVDIGEST_CI_SYSTEM: gha`, `DEVDIGEST_POST_AS: <post_as>`,
       and `run: node .devdigest/runner/index.js`; upload-artifact pinned, `if: always() && …present == 'true'`, `name:
       devdigest-result`, `path: devdigest-result.json`, `if-no-files-found: ignore`. No `${{ github.event.* }}` other than
       `base.sha` and `number`, no `pull_request_target`, no `devdigest/review-action`. **circle / jenkins / cli** (CI-AC38):
       header comment stating that the checked-out `.devdigest/` is used, so a PR can change its own reviewer, and
       pointing to GitHub Actions for base-commit isolation (Q1-a), plus which secrets to configure.
       `GITHUB_REPOSITORY='<owner/name>'` is written as a literal (the imported repo, validated by the contract regex),
       `DEVDIGEST_CI_SYSTEM` is set, and the PR number comes from `CIRCLE_PULL_REQUEST` (`${VAR##*/}`) or `CHANGE_ID`.
       It must match `^[1-9][0-9]*$`; a non-PR build echoes "not a pull request build, skipping" and exits 0. The runner
       exit code is kept. Artifacts: `store_artifacts: path: devdigest-result.json` (circle) or `post { always {
       archiveArtifacts artifacts: 'devdigest-result.json', allowEmptyArchive: true } }` with `withCredentials` string
       bindings and single-quoted `sh` (jenkins). The cli script parses `--pr <n>` (exit 2 with a usage line on anything
       else), requires `OPENROUTER_API_KEY` and `GITHUB_TOKEN` from the environment, exports `PR_NUMBER` and
       `PR_HEAD_SHA=$(git rev-parse HEAD)`, and runs `node .devdigest/runner/index.js`. Circle and Jenkins pass
       `PR_HEAD_SHA` from `CIRCLE_SHA1` / `GIT_COMMIT`. Every file passes the runner only environment variables.
    4. `ports.ts`: `CiStore` (findRepo by full name → `{ id, fullName, defaultBranch }`; `memoryForExport(ws, repoId)` →
       `repo` rows of that repo + `global` rows, `team` excluded; installation get/list/upsert/status update;
       `knownRunIds`; `ingestRun(record) → 'inserted' | 'duplicate'`; `listRuns(ws, filter)`; last run per installation),
       `CiAgentSource` (agent by id in the workspace; its enabled linked skills in order), `RunnerBundleSource`
       (`list()` path + size, `read()` contents; `null` when missing), `ShellSyntaxCheck`, `getGitHub: () =>
       Promise<GitHubClient>`, `now()`, `CiLogger` (`info`, `warn`).
    5. `application/export.service.ts`: `preview` (agent 404; repo must be imported; files in AC3 order: manifest → skills
       → memory.jsonl → runner files `{ kind: 'runner', editable: false, contents: null }` → CI file `{ editable: true }`;
       manifest path = the installation's stored `manifest_path` when this agent already has one there); `install`
       (`open_pr`): repo taken by another agent or target → `AppError('ci_repo_taken', '<repo> already runs <agent> via
       <target>', 409)`; `ci_file_override` validated (YAML for gha/circle, `ShellSyntaxCheck` for cli) →
       `AppError('ci_file_invalid', <reason>, 422)`; bundle missing → `AppError('runner_bundle_missing', 'Runner bundle
       missing: build agent-runner first', 409)`; then `findOpenPr` → `commitFiles({ branch: 'devdigest/ci', base:
       defaultBranch, resetToBase: !openPr, files })` → `openPullRequest` only when none is open; any GitHub error →
       `AppError('github_error', <GitHub's message> + a hint naming Contents / Pull requests / Workflows write, 502)` and
       nothing stored; on success upsert the installation (`pr_open`, versions, PR url and number). `zip`: same
       validation, `application/zip` bytes with every file at its repo path, installation upserted as `manual`. One log
       line `{ agent_id, repo, target, action, file_count, outcome }` without contents.
    6. `application/refresh.service.ts`: one in-flight promise per workspace. For every installation in `pr_open` call
       `getPullRequestState` → `active` / `pr_closed`. For each `gha` installation: one `listWorkflowRuns(createdSince =
       installed_at)`. Skip ids already in `ci_runs` and conclusions other than `success` / `failure`; at most 20 new runs
       per installation, newest first. Per run: `listRunArtifacts` → none → `artifact_missing`, `expired` →
       `artifact_expired`, size > 1 MB → `rejected`; `downloadArtifact(…, 1 MB)` → unzip → JSON ≤ 256 KB →
       `verifyArtifact` (reject → `rejected` and log `ci.refresh.reject run_id=<id> reason=<reason>`, no content) →
       `ingestRun`. A GitHub error on one run → `github_error`; on a listing → also `degraded = true` with a message.
       Return `CiRefreshResult`; log `{ installations, runs_seen, accepted, skipped_by_reason, github_calls, duration_ms }`.
    7. `application/query.service.ts`: `installations(ws, agentId)` and `runs(ws, filter)` (≤ 200, newest first;
       `agent_name` from the agent, `null` → "—" in UI).
    8. `repository.ts` + `mapper.ts` (stores return contract or domain types, never rows): `ingestRun` in one
       `db.transaction` (insert `agent_runs` → `run_traces` → `ci_runs … onConflictDoNothing({ target: [workspaceId,
       githubRunId] }).returning()`; empty → `tx.rollback()` → `'duplicate'`). Every query is filtered by `workspace_id`.
       `infrastructure/runner-bundle.ts` (reads a directory given in its constructor, skips `*.map` and `*.d.ts`, requires
       `index.js`, ≤ 5 MB), `infrastructure/shell-check.ts` (`execFile('bash', ['-n'])` with the script on stdin, 5 s
       timeout, first stderr line as the reason), `infrastructure/agent-source.ts` (structural wrapper over
       `c.agentsRepo.getById` / `linkedSkills`, filtering `skill.enabled`).
    9. `wiring.ts`: `createCiServices(c, logger)`; runner dir =
       `fileURLToPath(new URL('../../../../agent-runner/dist/', import.meta.url))`; `getGitHub = () => c.github()`.
       `routes.ts` (Zod params, query and body; one service call each): `POST /agents/:id/export-ci` (rate limit 10/min;
       zip → `reply.type('application/zip').header('content-disposition', 'attachment; filename="devdigest-ci-<slug>.zip"')`),
       `GET /agents/:id/ci-installations`, `GET /ci/runs` (`days` 7|30|90 optional, `agent` uuid, `repo`, `status`,
       `source`, `limit` ≤ 200), `POST /ci/refresh` (rate limit 30/min).
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, security, typescript-expert
  - **Owned paths:** `server/src/modules/ci/**`
  - **Depends-on:** T1
  - **Risk:** high (security-critical generator and ingest; GitHub side effects)
  - **Known gotchas:** On `pull_request` runs `GITHUB_SHA` is the merge commit; the run's `head_sha` is the PR head, so
    compare with the artifact's `head_sha` (the runner takes it from the event payload). `listWorkflowRuns` by file name
    404s until the workflow has run once (handled in the port as `[]`). The setup PR's own run uploads no artifact (the
    base has no runner yet) and is counted under `artifact_missing`, which is expected. `actions_run_url` and `pr_title` come
    from the API run object, never from the artifact. Cross-module reads go through a structural interface over
    `c.agentsRepo`, never `agents/repository.ts` (R8; server INSIGHTS 2026-11-29; pattern:
    `server/src/modules/eval/wiring.ts:31-32`). The logger is passed into wiring as in `eval/routes.ts:65`. `fflate` and
    `yaml` are pure and allowed in `domain/`; `node:fs` and `node:child_process` only in `infrastructure/`. Cost `null` is
    unknown, never 0 (server INSIGHTS 2026-11-22). Install budget: `findOpenPr` 1 + `commitFiles` 5–6 + `openPullRequest`
    1 ≤ 8 calls. Skill names are mostly slugs already (`SkillSlug`, `knowledge.ts:194`), but older names may not be, so
    always slugify. Upstream `0574487` differs: it read fs inside the service, used `@v4` tags (unpinned), `fork ==
    false`, no provenance binding on ingest, and a hand-rolled zip reader. Do not copy those parts.
  - **Acceptance:** `pnpm --dir server typecheck` · `pnpm --dir server arch:check` (no new violations; judge the module
    with `--max-depth 1` if needed, server INSIGHTS 2026-11-29) · `pnpm --dir server exec vitest run --exclude
    '**/*.it.test.ts'` green. Main session after W2, with API :3201 on `devdigest_ci` and the demo repo imported
    (`POST /repos {"url":"https://github.com/PolishchukViacheslav/devdigest-ci-demo"}`):
    `curl -s -XPOST localhost:3201/agents/<id>/export-ci -H 'content-type: application/json'
    -d '{"repo":"PolishchukViacheslav/devdigest-ci-demo","action":"preview"}' | jq '[.files[]|{path,kind,editable}]'`
    lists the manifest, skills, `memory.jsonl`, runner (`contents: null`) and `.github/workflows/devdigest-review.yml`
    (editable) in that order (CI-AC3). Each `memory.jsonl` line parses as `CiMemoryEntry`, and the line count equals
    `select count(*) from memory where scope='global' or (scope='repo' and repo_id=<demo repo id>)` on `devdigest_ci`
    (CI-AC15). `triggers` / `post_as` changes show in `on.pull_request.types` and `DEVDIGEST_POST_AS` (CI-AC4). The
    spec's generated-file greps pass for each target saved to the scratchpad (CI-AC9, CI-AC10, CI-AC37, CI-AC38: `bash
    -n run-review.sh && ! bash run-review.sh --pr abc`). `action: zip` → `unzip -l` lists exactly the preview paths
    (CI-AC6). An invalid YAML override → 422 `ci_file_invalid` and `select count(*) from ci_installations` unchanged
    (CI-AC7). `POST /ci/refresh` → `{"accepted":0,…}` and `GET /ci/runs` → `[]`. No GitHub write in this check: open_pr
    runs only in DC-12.
  - **Commit (main session):** `feat(ci): export agents to CI and ingest GitHub Actions results`

- **T3 — Client CI: CI tab, Export wizard, CI Runs page, CI data layer**
  - **Satisfies:** CI-AC1, CI-AC2, CI-AC3, CI-AC4, CI-AC5, CI-AC6, CI-AC7, CI-AC19, CI-AC20, CI-AC21, CI-AC22, CI-AC23,
    CI-AC24, CI-AC25, CI-AC37
  - **Action:**
    1. Data layer (DATA-1…3): `client/src/lib/queries/ciQueries.ts` (`ciQueries.all()`, `installations(agentId)`,
       `runs(filters)`, `preview(agentId, input)`; POST preview as a query with `staleTime: 0`), and
       `client/src/lib/queries/ciMutations.ts` (`install` → `open_pr`; `downloadZip` → raw `fetch` to `API_BASE` with the
       body and `action: 'zip'`, maps a non-OK response to `ApiError` like `apiFetch`, returns a `Blob`; `refresh`;
       `onSuccess` invalidates `ciQueries.all()`). One thin hook per file: `useGetCiInstallations.ts`,
       `useGetCiRuns.ts`, `useGetCiExportPreview.ts`, `useInstallCi.ts`, `useDownloadCiZip.ts`, `useRefreshCi.ts`.
    2. `AgentEditor/_components/CiTab/` (replaces the T1 stub; `CiTab({ agent })`): exported state per CI-AC22
       ("CI deployment", "Active in N repos" where N = installations that are `active` or `manual`, "Update CI config",
       "Add to CI", the "Fail CI on" card, one row per installation (repo, CI-system badge, status PR open / Active /
       PR closed / Manual, CI file version, last run status + relative time for gha or "runs not ingested"), the
       "Update available" badge (CI-AC24), the dashed "Add repository" button, the 20 latest CI runs via
       `CiRunsTable`); empty state per CI-AC25; refresh once on mount (CI-AC19) with the skipped-counts notice.
       `FailOnCard.tsx`: three toggle buttons in a `<fieldset>` with `aria-pressed`; a click calls `useUpdateAgent()`
       `mutate({ id, patch: { ci_fail_on } })` and on success invalidates `ciQueries.installations(agentId)`; `any`
       shows no selection and "Currently: any severity (set in Config)" (CI-AC23).
    3. `CiTab/ExportWizard/` (`ExportWizard.tsx`, `TargetStep.tsx`, `PreviewStep.tsx`, `ConfigureStep.tsx`,
       `InstallStep.tsx`, `constants.ts`, `helpers.ts`, `styles.ts`): kit `Modal` 720 px + `ExportWizardSteps`; Target
       = four cards (gha "recommended" default, accent outline) + repo picker limited to `useActiveRepo().repos`, preset to
       the active repo (CI-AC1, CI-AC2); Preview = "FILES TO CREATE" list, the selected file's own content, the CI file
       editable (textarea) and badged "editable", runner rows show size only (CI-AC3); Configure = trigger chips (≥ 1
       required, Q15) + "Post results as" radios + the required-check callout text from CI-AC4 for gha, and for other
       targets a note instead of chips (CI-AC37); a Configure change drops the manual edit and shows "manual edits were
       replaced" (Q16); Install = "Open a PR with these files" (default) / "Copy files as a zip", "GitHub Action setup
       docs →" link to the README `#setup` anchor, button disabled while pending, error reason shown in the step with
       choices and edits kept (CI-AC7), success shows the PR link and the `OPENROUTER_API_KEY` reminder (CI-AC5); zip
       saves the blob through an object URL (CI-AC6). "Update CI config" opens it preset to the first outdated
       installation's repo and target (else the first installation) (CI-AC24).
    4. `client/src/components/CiRunsTable/` (two consumers: CI Runs and the CI tab): columns per CI-AC20; findings as
       per-severity icon counts or "—"; cost "—" when null; Status badges with text; "Trace" = `next/link` to
       `traceHref(…)`; GitHub Actions link only when `actions_run_url` starts with `https://github.com/`
       (`rel="noreferrer noopener"`, new tab); `pr_title` rendered as plain text.
    5. `client/src/app/ci-runs/page.tsx` (thin, Suspense for `useSearchParams`) + `_components/CiRunsView/`: header,
       subtitle, dot + "auto-refresh on", "Refresh" (CI-AC19); refresh on mount and every 60 s while visible; filter
       chips in the URL (`days` 7 default / 30 / 90, `agent`, `repo`, `status`, `source` with options from the loaded
       runs) (CI-AC21); empty state with "Set up CI for an agent" → `/agents/<first enabled>?tab=ci`, else `/agents`
       (CI-AC25); skeleton and `ErrorState` + Retry; mounts `RunTraceSlot`. The CI tab also mounts `RunTraceSlot`.
    6. `client/messages/en/ci.json`: add the new strings (existing keys stay: future-milestone pieces are not dead code).
       The required-check callout uses the design text, not `blockMergeDesc` (spec design gap).
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, typescript-expert
  - **Owned paths:** `client/src/lib/queries/ciQueries.ts`, `client/src/lib/queries/ciMutations.ts`,
    `client/src/lib/hooks/useGetCiInstallations.ts`, `client/src/lib/hooks/useGetCiRuns.ts`,
    `client/src/lib/hooks/useGetCiExportPreview.ts`, `client/src/lib/hooks/useInstallCi.ts`,
    `client/src/lib/hooks/useDownloadCiZip.ts`, `client/src/lib/hooks/useRefreshCi.ts`,
    `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/**`, `client/src/app/ci-runs/**`,
    `client/src/components/CiRunsTable/**`, `client/messages/en/ci.json`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:** No `'use client'` on query/mutation modules (NXT-1). Messages are ICU: no `{` or `<word>` in plain
    text (`--pr <number>` must be quoted ICU-style or rephrased; client INSIGHTS 2026-12-14). Inline errors use
    `role="alert"`, not `status` (toast region; client INSIGHTS 2026-11-29). A labelled skeleton needs `role="status"`,
    and a code block is labelled with `<figure>` + `<figcaption>`, never `aria-label` on `<pre>` (Biome errors; client
    INSIGHTS 2026-11-29, 2026-12-13). Use `--ok` / `--warn` / `--crit` tokens (`--success` etc. are undefined; client
    INSIGHTS 2026-12-14). Keep the Install mutation; don't `reset()` it while pending (client INSIGHTS 2026-12-14). No
    `useEffectEvent` (client INSIGHTS 2026-11-30). `noPropertyAccessFromIndexSignature`: destructure parsed JSON. Run
    `pnpm lint` before handing off. Upstream `0574487` used `index.ts` barrels, multi-hook files and a hand-rolled
    client zip; don't copy those.
  - **Acceptance:** `pnpm --dir client typecheck` · `pnpm --dir client lint` · `pnpm --dir client test` (existing suite
    green; no `IntlError` in stderr). Main session after W2 on :3200 (API :3201): CI tab empty state → Add to CI opens the
    wizard at Target with GitHub Actions selected and the active repo preset (CI-AC1, CI-AC25); the four cards select
    (CI-AC2); Preview lists the files and shows each file's own content, only the CI file editable (CI-AC3); Configure
    chips/radios/callout (CI-AC4) and the note for CircleCI / Jenkins / CLI with their CI file paths (CI-AC37); zip
    downloads (CI-AC6); an invalid edited YAML shows the reason in Install with edits kept (CI-AC7); Fail CI on saves at
    once (`GET /agents/:id` shows the value) (CI-AC23); CI Runs empty state, Refresh notice, URL filters survive reload
    (CI-AC19, CI-AC21, CI-AC25); `/ci-runs` is marked active in the sidebar (CI-AC34). Full CI-AC5, CI-AC20, CI-AC22 and
    CI-AC24 rows need real installations and runs → DC-12.
  - **Commit (main session):** `feat(ci): Export to CI wizard, CI tab and CI Runs page`

- **T4 — Per-agent stats: server `agent-stats` module, Stats tab, Agent Performance, agent cards**
  - **Satisfies:** CI-AC26, CI-AC27, CI-AC28, CI-AC29, CI-AC30, CI-AC31, CI-AC32, CI-AC33, CI-AC35
  - **Action:**
    1. Server `domain.ts` (pure): `acceptRate(accepted, dismissed)` → `null` when the denominator is 0; UTC day series
       (zero-filled) and six UTC Monday-start weeks w1–w6; previous-window deltas; top-N shares; task sets and
       `comparable` / `shared_task_count` over agents with ≥ 1 run (≤ 1 such agent → comparable); averages over completed
       runs with a known value only; `null` cost never summed, counted as `cost_unknown_runs`.
    2. `ports.ts` `StatsStore`; `repository.ts` (SQL via Drizzle `sql`, all filtered by `workspace_id`): runs in the window
       with `status <> 'running'` (local and `source = 'ci'`), their task `(repo, pr)` (local: `pr_id` →
       `pull_requests.number` + `repos.full_name`; CI: `ci_runs.repo` + `pr_number` via `agent_run_id`); local finding
       counts by severity, category and triage from `findings` ⋈ `reviews` (`reviews.agent_id`, `reviews.created_at` in
       the window); CI severity counts from the `ci_runs` count columns and categories from `jsonb_array_elements
       (ci_runs.findings)`; skill heading counts with `regexp_matches(trace->'prompt_assembly'->>'skills', '### Skill:
       ([^\n(]+) \(', 'g')` and memory-text counts from `jsonb_array_elements(trace->'memory_pulled')` (inside SQL; never
       select whole traces); run history (20 newest, local + CI, with repo and PR); cost by agent (deleted agent →
       label "Deleted agent") and by model.
    3. `service.ts` (`AgentStatsService` with a `deps` object): `stats(ws, agentId, days=30)` (404 when the agent is not
       in the workspace) and `performance(ws, days)`; `wiring.ts`; `routes.ts` replaces the T1 stub:
       `GET /agents/:id/stats` (`days` default 30) and `GET /agent-performance` (`days` 7|30|90, default 30).
    4. Client data: `client/src/lib/queries/agentStatsQueries.ts`, `useGetAgentStats.ts`, `useGetAgentPerformance.ts`.
    5. `client/src/components/AcceptRate/` (three consumers): "78% · 39/50 triaged in studio · 12 untriaged" or "—" with
       "no triaged findings"; green ≥ 60%, amber below; compact variant for cards (CI-AC26, CI-AC35).
    6. `AgentEditor/_components/StatsTab/` (replaces the T1 stub): four cards via kit `MetricCard`, `Sparkline` and
       `CircularScore` (cost delta green when lower, Q25), "Most-used skills", "Most-pulled memory" or "No memory pulled
       yet", stacked w1–w6 bars with counts on hover and a text equivalent, category `Donut` with counts, Run history (20)
       with local/CI badges and "View trace" → `traceHref`; mounts `RunTraceSlot`; skeleton, error + Retry, per-card
       degradation (CI-AC27…CI-AC29).
    7. `client/src/app/agent-performance/page.tsx` (thin) + `_components/AgentPerformanceView/`: header + design subtitle,
       period selector 7/30/90 in the URL (default 30); summary cards; comparability caveat above the table when
       `comparable = false` (per-agent task counts + shared count) (CI-AC33); rows with a Cpu tile in a stable colour
       from the agent id (Q18), accept rate with denominator and a trend arrow, sorted by accept rate descending, "View" →
       `/agents/<id>?tab=stats` (CI-AC30); the row is a `<button aria-expanded>` that toggles the "last 5 runs · avg <s>s ·
       $<cost>" line with sparkline and local/CI counts (CI-AC31); "Cost breakdown" By agent / By model donuts and the
       unknown-cost note (CI-AC32).
    8. `AgentCard`: "<n> runs · <x>% accept · $<avg> avg" from `useGetAgentPerformance(30)` row by id, rendered only when
       runs > 0 and data loaded (CI-AC35).
    9. `client/src/vendor/ui/charts/Donut.tsx`: optional `formatValue?: (v: number) => string` (default keeps today's
       `valuePrefix + toFixed(2)`). `client/messages/en/agentPerformance.json`: new strings, subtitle from the design.
  - **Module:** server + client
  - **Type:** backend + ui
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, react-frontend-architecture,
    react-best-practices, next-best-practices, typescript-expert
  - **Owned paths:** `server/src/modules/agent-stats/**`, `client/src/lib/queries/agentStatsQueries.ts`,
    `client/src/lib/hooks/useGetAgentStats.ts`, `client/src/lib/hooks/useGetAgentPerformance.ts`,
    `client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/**`, `client/src/app/agent-performance/**`,
    `client/src/app/agents/_components/AgentCard/**`, `client/src/components/AcceptRate/**`,
    `client/src/vendor/ui/charts/Donut.tsx`, `client/messages/en/agentPerformance.json`
  - **Depends-on:** T1
  - **Risk:** medium (SQL correctness of the accept rate and the task sets)
  - **Known gotchas:** Agent run statuses are `running | done | failed | cancelled`; CI rows are `done` or `failed`.
    Seeded reviews may have `run_id: null`, which is why attribution uses `reviews.agent_id` (client INSIGHTS
    2026-11-22). `cost_usd` null = unknown (server INSIGHTS 2026-11-22). Keep every new type from the shared contract
    (`import type`). `onMouseEnter` on a div fails Biome; use the row button's hover style or `onPointerEnter` (client
    INSIGHTS 2026-11-29). AgentCard tests already wrap a `QueryClient`, but the new query must render nothing while it is
    loading or failed. Biome: format only your own folders (client INSIGHTS 2026-12-06).
  - **Acceptance:** `pnpm --dir server typecheck` · `pnpm --dir server arch:check` · `pnpm --dir server exec vitest run
    --exclude '**/*.it.test.ts'` · `pnpm --dir client typecheck` · `pnpm --dir client lint` · `pnpm --dir client test`.
    Main session after W2: `curl -s localhost:3201/agents/<id>/stats?days=30 | jq '{accepted,dismissed,pending,accept_rate,
    runs_local,runs_ci,task_count}'` equals the SQL count `select count(*) filter (where f.accepted_at is not null),
    count(*) filter (where f.dismissed_at is not null and f.accepted_at is null), count(*) filter (where f.accepted_at is
    null and f.dismissed_at is null) from findings f join reviews r on r.id=f.review_id where r.agent_id='<id>' and
    r.created_at >= now()-interval '30 days'` on `devdigest_ci` (CI-AC26); `curl -s
    'localhost:3201/agent-performance?days=30' | jq '{comparable,shared_task_count,totals}'` (CI-AC30, CI-AC32, CI-AC33);
    `curl -w '%{time_total}'` on both under 0.5 s / 0.8 s; UI on :3200: Stats tab cards, skills, memory, bars, donut with
    integer counts, run history (CI-AC27…CI-AC29); Agent Performance header, cards, caveat, row toggle by mouse and Enter
    (CI-AC30, CI-AC31); agent cards show the line (CI-AC35); `/agent-performance` active in the sidebar (CI-AC34).
  - **Commit (main session):** `feat(stats): per-agent stats and Agent Performance`

### Phase 3 — Runner   (runs: sequential, W3: T5)
- **T5 — agent-runner: memory, provenance artifact v2, wrapped PR text, fail-closed errors, docs**
  - **Satisfies:** CI-AC8, CI-AC11, CI-AC12, CI-AC13, CI-AC14, CI-AC16
  - **Action:**
    1. `src/context.ts` (environment only, no network): validate `GITHUB_REPOSITORY` against
       `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$` and `PR_NUMBER` as a positive integer; `ci_system` from `DEVDIGEST_CI_SYSTEM`
       (`gha|circle|jenkins|cli`, else `gha` when `GITHUB_ACTIONS === 'true'`, else `cli`); on gha read
       `pull_request.title`, `body`, `head.sha`, `base.sha` from `GITHUB_EVENT_PATH` and `GITHUB_REPOSITORY_ID`,
       `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT` from the env; elsewhere `PR_HEAD_SHA` from the env (40-hex). `config_sha` =
       base SHA on gha, otherwise `null`.
    2. `src/run.ts`, in this order: context (failure → log + exit 1, no artifact; see Feasibility) → empty
       `OPENROUTER_API_KEY` → `failed/missing_api_key` → manifest + skills (`AgentManifest` from `@devdigest/shared`, no
       local schema; a bad slug or a missing skill → `manifest_invalid`) → memory (never fatal) → diff, and off GitHub
       Actions also the PR title and body from the PR JSON (new `fetchPr` in `src/github.ts`); failure →
       `diff_unavailable`; keep `stripIgnoredFiles` → `reviewPullRequest` with
       `task: \`Review PR #${n}: ${wrapUntrusted('pr-title', title)}\``, `prDescription: body`, skills as
       `### Skill: <slug> (ci)\n<body>`, `memory: selected.map(e => e.content)`, and `onEvent` into the log collector
       (`llm_error` on throw) → deterministic gate (`countBlockers` / `gateTriggered` with the manifest's `ci_fail_on`,
       never the model's verdict) → post per `DEVDIGEST_POST_AS` (one review: REQUEST_CHANGES when the gate triggers, else
       COMMENT; or one comment; or nothing) → failure while posting → `github_error` → write `devdigest-result.json`
       once, at the end, on every path whose context resolved. Exit 1 when the gate triggered or on any failure, else 0
       (Q7).
    3. `src/memory.ts`: read `<devdigestDir>/memory.jsonl` (missing → none); each line `CiMemoryEntry.safeParse`,
       malformed lines skipped and counted; `scope` repo or global; rank by overlap with the changed paths and identifiers
       on added lines, then `confidence`, then `updated_at`; ≤ 10 entries and ≤ 2,000 tokens (`estimateTokens`); log
       `memory: <n> of <m> entries (<k> malformed skipped)`; return the entries for `memory_pulled` (text cut to 500).
    4. `src/artifact.ts` v2 builder validated by `CiResultArtifact`: fields only from an allow-list, never from the
       environment except the listed ids; findings ≤ 50 (title ≤ 200); log ≤ 200 × 500 chars (`src/log.ts` collector);
       shrink the log, then the findings, until the JSON is ≤ 256 KB; `verdict` `request_changes` / `comment` (`null` on
       failure); `grounding { kept, dropped }` from the outcome. `src/version.ts`: `RUNNER_VERSION` from
       `package.json`, `dependencies.reviewer_core` from `../reviewer-core/package.json`, `node: process.version`.
    5. `src/skills.ts`: resolved path must stay inside `<devdigestDir>/skills` (defence in depth over the slug regex).
       `src/index.ts`: wire the new env (`DEVDIGEST_CI_SYSTEM`, `PR_HEAD_SHA`), print `[agent-runner]` summary lines,
       never print an env value.
    6. Docs: `agent-runner/README.md` gets a `## Setup` section (secrets `OPENROUTER_API_KEY` and, for non-GitHub
       targets, `GITHUB_TOKEN`; studio token permissions Contents / Pull requests / Workflows write + Actions read; add
       "DevDigest Review" as a required check; the fork policy for CircleCI and Jenkins; that only GitHub Actions isolates
       the base commit); `agent-runner/CLAUDE.md` updated for v2 and memory; root `CLAUDE.md` Map gains the
       `agent-runner/` row (npm scripts, pnpm install), nothing else.
  - **Module:** agent-runner
  - **Type:** core
  - **Skills to use:** typescript-expert, security, zod
  - **Owned paths:** `agent-runner/src/**` (non-test files), `agent-runner/README.md`, `agent-runner/CLAUDE.md`,
    `agent-runner/insights/INSIGHTS.md`, `CLAUDE.md` (root; the Map row only)
  - **Depends-on:** T1
  - **Risk:** high (runs untrusted PR content with a secret in CI)
  - **Known gotchas:** reviewer-core must have its own `node_modules` (`npm ci`): ncc and tsc resolve `openai` from
    `../reviewer-core/node_modules`. Do not pre-wrap memory texts: A wraps the memory section (Feasibility). The
    `GITHUB_TOKEN` of Actions cannot APPROVE, so keep the APPROVE → COMMENT downgrade
    (`agent-runner/src/github.ts`). The bundle runs from `.devdigest/runner/` with no `package.json`, which relies on Node
    22 ESM detection; smoke-test it from an empty directory. Never put a secret into the artifact, a log line or a posted
    body. Keep the PR title out of anything a shell evaluates. Upstream tests in `src/*.test.ts` encode the replaced v1
    behaviour (no artifact on failure, v1 fields); the implementer does not edit tests: the test-writer updates them.
    Upstream `b37f060`'s "PR changes DevDigest config" notice is not required by this spec (edge-case table: no extra
    notice).
  - **Acceptance:** non-test sources typecheck:
    `npm --prefix agent-runner run typecheck 2>&1 | grep 'error TS' | grep -v '\.test\.ts'` prints nothing ·
    `cd agent-runner && pnpm build` succeeds and `du -sk dist` ≤ 5120 · smoke from an empty scratch dir:
    `GITHUB_REPOSITORY=o/r PR_NUMBER=1 PR_HEAD_SHA=$(printf 'a%.0s' {1..40}) DEVDIGEST_CI_SYSTEM=cli node <dist>/index.js;
    echo $?` → `1`, and `devdigest-result.json` has `outcome.status = failed`, `error_kind = missing_api_key`, and
    `grep -c 'sk-or-' devdigest-result.json` = 0 (CI-AC16) · `git grep -nE "AgentManifest = z" -- agent-runner` is
    empty (CI-AC8) · `git grep -n "title" -- agent-runner/src/run.ts` shows the PR title reaching `reviewPullRequest`
    only inside `wrapUntrusted(` (CI-AC13 hardening). Test failures limited to the superseded upstream assertions are
    expected until the test-writer pass; the main session lists them in the W3 report.
  - **Commit (main session):** `feat(agent-runner): memory, provenance artifact and wrapped PR text for CI reviews`

## AC coverage
Tests named below are written by the `--with-tests` test-writer pass (implementers write none, DC-5). "DC-12" = the
main session's live check on `PolishchukViacheslav/devdigest-ci-demo` (GitHub Actions only).

| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| CI-AC1 | P1 | UI check | T3 | `ExportWizard.test.tsx` › "opens at Target with GitHub Actions and the active repo preset" + UI check after W2 |
| CI-AC2 | P2 | UI check | T3 | `ExportWizard.test.tsx` › "selects CircleCI, Jenkins and Generic CLI cards" + UI check |
| CI-AC3 | P1 | UI check · command | T2, T3 | `server/test/ci-export-service.test.ts` › "preview lists manifest, skills, memory, runner (size only) and the CI file in order"; `ExportWizard.test.tsx` › "Preview shows each file's own content, only the CI file editable"; curl in T2 Acceptance |
| CI-AC4 | P1 | UI check · command | T2, T3 | `server/test/ci-domain.test.ts` › "workflow types and DEVDIGEST_POST_AS follow the choices"; `ExportWizard.test.tsx` › "Configure chips, radios and the required-check callout" |
| CI-AC5 | P1 | live check | T1, T2, T3 | `ci-export-service.test.ts` › "open_pr writes one commit on devdigest/ci and opens or reuses the PR" (mock GitHub); DC-12: `gh api repos/PolishchukViacheslav/devdigest-ci-demo/pulls/<n>/commits --jq length` = 1, default-branch head unchanged |
| CI-AC6 | P2 | UI check · command | T2, T3 | `ci-export-service.test.ts` › "zip holds exactly the preview paths and records a manual installation"; `unzip -l` in T2 Acceptance |
| CI-AC7 | P2 | UI check · command | T2, T3 | `ci-export-service.test.ts` › "invalid CI file, taken repo, GitHub error, missing bundle store nothing"; `ExportWizard.test.tsx` › "Install error keeps choices and edits"; DC-12 with a read-only token |
| CI-AC8 | P1 | command · runner test | T1, T2, T5 | `git grep -nE "AgentManifest = z" -- agent-runner server/src` → only the shared contract; `agent-runner/src/manifest.test.ts` › "rejects a skill slug with a path" |
| CI-AC9 | P1 | command · live | T2 | `ci-domain.test.ts` › "workflow: pull_request only, exact permissions, fork skip, bundled runner"; spec greps; DC-12 |
| CI-AC10 | P1 | command | T2 | `ci-domain.test.ts` › "every uses: is an actions/* action pinned to 40 hex; timeout ≤ 15; secret only in env; no PR text in run:"; spec greps |
| CI-AC11 | P1 | live check | T2, T5 | `ci-domain.test.ts` › "checks out the base sha without credentials and skips without a runner"; DC-12: a PR setting `ci_fail_on: never` with a CRITICAL is still red |
| CI-AC12 | P1 | live · runner tests | T5 | `agent-runner/src/run.test.ts` › "exits 1 when a grounded finding meets ci_fail_on, 0 for never"; DC-12 red required check |
| CI-AC13 | P1 | live · runner tests | T5 | `run.test.ts` › "posts one review (REQUEST_CHANGES or COMMENT), one comment, or nothing"; DC-12 |
| CI-AC14 | P1 | live · command | T5 (+ A's prompt section) | `agent-runner/src/memory.test.ts` › "keeps ≤ 10 entries ≤ 2,000 tokens ranked by overlap, confidence, recency; skips malformed lines"; DC-12 log line `memory: n of m entries`; untrusted wrapping checked in M5, after M1 brings A's prompt change |
| CI-AC15 | P2 | command | T2 | `ci-domain.test.ts` › "memory.jsonl: one CiMemoryEntry per repo/global entry, ≤ 200 lines, ≤ 256 KB, empty file"; SQL count in T2 Acceptance |
| CI-AC16 | P1 | live · runner tests | T1, T2, T5 | `agent-runner/src/artifact.test.ts` › "v2 artifact validates, carries provenance, contains no env value"; `run.test.ts` › "failures write a failed artifact with error_kind"; T5 smoke; DC-12 `grep -c sk-or-` = 0 |
| CI-AC17 | P1 | command · log | T1, T2 | `ci-domain.test.ts` › "verifyArtifact rejects version 1, schema, repo id, fork, PR, SHA and run id mismatches"; `server/test/ci-refresh-service.test.ts` › "tampered SHA is rejected and logged with reason=sha_mismatch" |
| CI-AC18 | P1 | command | T1, T2 | `server/test/ci-store.it.test.ts` › "ingest writes agent run (source ci), trace and ci run once; a second and a concurrent refresh add nothing"; DC-12 refresh twice |
| CI-AC19 | P2 | UI check · command | T2, T3 | `ci-refresh-service.test.ts` › "updates setup-PR status and counts skipped runs per reason; GitHub down → degraded"; `CiRunsView.test.tsx` › "Refresh shows the skipped-counts notice" |
| CI-AC20 | P1 | UI check after DC-12 | T2, T3, M4 | `ci-store.it.test.ts` › "runs list is workspace-scoped, newest first, ≤ 200"; `CiRunsTable.test.tsx` › "renders repo, #n title as text, findings, cost dash, verdict, status, Trace and Actions links"; trace opening after M4 |
| CI-AC21 | P2 | UI check | T2, T3 | `CiRunsView.test.tsx` › "filters live in the URL and survive a remount"; `ci-store.it.test.ts` › "filters by days, agent, repo, status, source" |
| CI-AC22 | P1 | UI check | T2, T3 | `CiTab.test.tsx` › "shows CI deployment, Active in N repos, rows with status, CI file version and runs not ingested" |
| CI-AC23 | P1 | UI check · command | T2, T3 | `CiTab.test.tsx` › "Fail CI on saves at once; any shows no selection and the note"; `ci-export-service.test.ts` › "manifest carries the agent's ci_fail_on" |
| CI-AC24 | P2 | UI check · live | T1, T2, T3 | `ci-export-service.test.ts` › "update adds a commit to the open PR, or resets devdigest/ci and opens a new one"; `CiTab.test.tsx` › "Update available opens the wizard for that repo and target" |
| CI-AC25 | P2 | UI check | T3 | `CiTab.test.tsx` › "Not in CI yet"; `CiRunsView.test.tsx` › "No CI runs yet → first enabled agent's CI tab" |
| CI-AC26 | P1 | command · UI check | T4 | `server/test/agent-stats-domain.test.ts` › "accept rate = accepted ÷ triaged, null at 0"; `server/test/agent-stats.it.test.ts` › "stats match SQL counts"; `AcceptRate.test.tsx` |
| CI-AC27 | P2 | UI check · command | T4 | `StatsTab.test.tsx` › "four cards, cost delta green when lower" |
| CI-AC28 | P2 | UI check | T4 | `StatsTab.test.tsx` › "skills, memory or empty note, w1–w6 bars, category donut with integer counts" |
| CI-AC29 | P2 | UI check | T4, M4 | `StatsTab.test.tsx` › "20 newest runs with local/CI badges and View trace links"; trace opening after M4 |
| CI-AC30 | P1 | UI check · command | T4 | `AgentPerformanceView.test.tsx` › "header, period, cards, rows sorted by accept rate, View link"; curl in T4 Acceptance |
| CI-AC31 | P2 | UI check | T4 | `AgentPerformanceView.test.tsx` › "row toggles by click and Enter" |
| CI-AC32 | P2 | UI check · command | T4 | `agent-stats.it.test.ts` › "cost by agent and model excludes null cost, deleted agent slice"; `AgentPerformanceView.test.tsx` › "unknown-cost note" |
| CI-AC33 | P1 | UI check · command | T4 | `agent-stats-domain.test.ts` › "comparable false with per-agent task counts and shared count; one agent → no caveat"; `AgentPerformanceView.test.tsx` › "caveat above the table" |
| CI-AC34 | P2 | UI check | T1 | `client/src/vendor/ui/nav.test.ts` › "GLOBAL lists Agent Performance (Activity) and CI Runs (Workflow)"; UI check after W2 and after M1 (DC-10) |
| CI-AC35 | P3 | UI check | T4 | `AgentCard.test.tsx` › "shows runs, accept with denominator, avg cost when runs > 0" |
| CI-AC36 | P2 | UI check after DC-12 (after update from A) | T1, T2, M4 | `ci-domain.test.ts` › "ingest trace: source ci, manifest version, model, provider, SHA, runner and dependency versions, Actions link"; UI after M4 |
| CI-AC37 | P2 | UI check · command | T2, T3 | `ci-domain.test.ts` › "each target uses its CI file path"; `ExportWizard.test.tsx` › "non-GitHub targets show the note instead of chips" |
| CI-AC38 | P2 | command | T2 | `ci-domain.test.ts` › "CircleCI, Jenkins, CLI: runner only, no secret literal, PR number validated, non-PR builds skipped, artifact kept"; spec greps, `bash -n`, `--pr abc` exits non-zero |

Uncovered ACs: none. Partly after the run (no consent needed; the spec defines it so): the trace-opening parts of
CI-AC20 / CI-AC29 and CI-AC36 (merge step M4); the untrusted-memory part of CI-AC14 (A's reviewer-core change, M1).

## Execution brief (multi-agent only)
Every parallel implementer prompt must include:
- its task block verbatim and the Owned paths of every task running at the same time (hands off);
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`; `biome --write` / formatters on wide globs
  (format only owned files); lockfile edits; editing or adding test files (DC-5). See root `INSIGHTS.md`, 2026-12-06:
  two parallel implementers ran `git stash` in the shared checkout and hid each other's edits;
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- after the parallel run the main session checks `git stash list` and `git status` before committing;
- **runtime isolation:** only `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci API_PORT=3201
  WEB_PORT=3200` (+ `DEVDIGEST_CLONE_DIR=$HOME/.devdigest/workspace-ci`) for the API, `NEXT_PUBLIC_API_BASE=http://localhost:3201`
  and `pnpm exec next dev -p 3200` for the client. Never ports 3000/3001/3100/3101, never DBs `devdigest` or
  `devdigest_review`;
- implementers start no dev servers and make no live API calls; the main session runs the servers and the live checks
  between waves, after `git status` shows the wave settled (root INSIGHTS 2026-12-06: `tsx watch` restarts mid-request);
- no GitHub write from any implementer: `open_pr` runs only in DC-12;
- **wave checks (main session):** run-plan's table, plus `pnpm --dir server arch:check` and `pnpm --dir client lint` for
  waves that touch them; for W3 (`agent-runner`): `npm --prefix agent-runner run typecheck` and `npm --prefix agent-runner
  test`, where failures confined to `agent-runner/src/*.test.ts` files that assert the replaced v1 behaviour are expected
  and go to the test-writer, while any error in a non-test file is red. `agent-runner` typecheck is red from W1 to W3 by
  design (contracts move first);
- **commits (main session):** after each green wave, one commit per task with only that task's Owned paths, staged by
  explicit path (never `git add .`; untracked symlinks may exist in a worktree), with the message given in the task block.
  Messages name the feature and never use training-programme words or milestone codes (DC-13).

## Post-run steps (main session, outside `/run-plan`)
1. **Security review** (after plan-verifier): one `security-reviewer` pass limited to the CI-file generator
   (`server/src/modules/ci/domain/ci-files.ts`, `constants.ts`), the ingest path (`application/refresh.service.ts`,
   `domain/artifact-check.ts`, `domain/zip.ts`, `domain/ingest-record.ts`, `repository.ts` `ingestRun`, the new methods in
   `server/src/adapters/github/octokit.ts`) and `agent-runner/src/**`. Focus: secret exposure, PR text reaching a shell or
   an unwrapped prompt, `pull_request_target` / unpinned actions, artifact forgery and binding, zip bomb and size limits,
   tenancy of `/ci/*`. Findings go to the owner; fixes, if approved, are one implementer task within the fix budget.
2. **Evals** (CLAUDE.md files changed): `cd evals && pnpm install && pnpm eval:quality && pnpm eval:workflow`.
3. **Integration tests**: `cd server && DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci pnpm exec
   vitest run .it.test`.

## Merge with worktree A (main session; not implementer tasks)
- **M1** The owner updates B from `main` after A merges. Resolve only the expected conflicts: `client/src/vendor/ui/nav.ts`
  (GLOBAL order Memory, Multi-Agent Review, Agent Performance, CI Runs), `server/src/modules/index.ts` (keep both),
  the migration journal, `server/src/vendor/shared/contracts/trace.ts` and its client copy (keep both sides' fields),
  the INSIGHTS files (keep both).
- **M2** Regenerate B's migration: delete B's `server/src/db/migrations/0017_*.sql`, `meta/0017_snapshot.json` and B's
  `_journal.json` entry (keep A's 0017), then `cd server && pnpm db:generate` → B's changes come back as `0018_*.sql`;
  review that the SQL holds only the `ci_installations` / `ci_runs` changes. Never renumber by hand.
- **M3** Recreate `devdigest_ci` the same way it was created (clone of the dev DB), then `pnpm db:migrate` and
  `pnpm db:seed` (owner confirms the drop). Reason: drizzle's migrator applies only migrations newer than the last applied
  timestamp, so on a DB that already ran B's old 0017 it can silently skip A's 0017. Re-import the demo repo.
- **M4** Adapt to A (small code edits): `RunTraceSlot` renders A's shared drawer for `?trace=<runId>`; add the CI
  provenance rows (Source CI, manifest version, model, provider, short head SHA, runner and dependency versions, Actions
  link) to the drawer's config section when `config.source === 'ci'` (CI-AC36); map ingested `memory_pulled` to A's entry
  shape (id, scope, kind, text); if A added an active/archived state or agent attribution to `memory`, filter the export
  query accordingly (contracts: keep this agent's entries + unattributed ones).
- **M5** Repeat B's checks (spec "Merge order & verification commands"), run the boundary check `comm -12 …` (DC-6),
  then the **DC-12 live check** (recommended here, after M1–M4, so CI-AC14 and CI-AC36 are checked on the final code and
  no ingested data is lost to M3), then the nav check (DC-10) and the merge.

**What DC-12 needs from the product:** the wizard opens a real PR from `devdigest/ci` in
`PolishchukViacheslav/devdigest-ci-demo` (public, default branch `main`) with the manifest, skills, `memory.jsonl`,
runner and workflow in one commit; after the setup PR is merged, "Refresh" on CI Runs (or opening the CI tab) ingests the
completed run with repo, PR, head SHA, Actions link and trace. **Environment:** `agent-runner/dist` built after T5
(`cd agent-runner && pnpm build`); the studio secret `GITHUB_TOKEN` = a fine-grained PAT on the demo repo with Contents
read/write, Pull requests read/write, Workflows read/write, Actions read, Metadata read (or a classic PAT with `repo` +
`workflow`); the demo repo's Actions secret `OPENROUTER_API_KEY`; a ruleset or branch protection on `main` that requires
the "DevDigest Review" check; an agent with provider `openrouter`; a small test PR (≤ 3 files) with a planted CRITICAL
issue and no realistic secret literal (push protection). Evidence: one-commit check, red required check, review on
the PR, `gh run download <id> -n devdigest-result` validated against `CiResultArtifact` with `grep -c 'sk-or-'` = 0 in
the artifact and in `gh run view <id> --log`, refresh twice with an unchanged row count, screenshots.

## Testing strategy
- **Unit (test-writer, no Docker):** server `server/test/ci-domain.test.ts`, `ci-export-service.test.ts`,
  `ci-refresh-service.test.ts`, `ci-route.test.ts`, `agent-stats-domain.test.ts`, `agent-stats-service.test.ts` →
  `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'`. agent-runner `src/memory.test.ts`,
  `src/artifact.test.ts`, updated `src/run.test.ts` / `src/manifest.test.ts` → `npm --prefix agent-runner test`. Client:
  colocated `ExportWizard.test.tsx`, `CiTab.test.tsx`, `CiRunsView.test.tsx`, `CiRunsTable.test.tsx`, `StatsTab.test.tsx`,
  `AgentPerformanceView.test.tsx`, `AcceptRate.test.tsx`, extended `AgentCard.test.tsx` and `nav.test.ts` →
  `pnpm --dir client test` (react-testing-library skill).
- **Integration (Docker):** `server/test/ci-store.it.test.ts`, `server/test/agent-stats.it.test.ts` → post-run step 3.
- **Typecheck / lint / layers:** server, client, reviewer-core, agent-runner typechecks; `pnpm --dir server arch:check`;
  `pnpm --dir client lint`.
- **Live:** wave live checks in the task blocks; DC-12 after M4.
- **Generated files:** the spec's grep block on the four CI files saved from preview.
- **Budgets:** `curl -w '%{time_total}'` × 20 on `/agents/:id/stats`, `/agent-performance`, `/ci/runs`, preview; time
  `POST /ci/refresh`; `du -sk agent-runner/dist`; zip and preview sizes.

## Risks & mitigations
- Contract churn breaks the upstream runner between W1 and W3 → expected and stated in the brief; T5 rewrites
  `artifact.ts`; the W3 gate separates superseded tests from real errors.
- A forged artifact from a write-access PR author → ingest binds the artifact to the API's run id, head SHA, PR, repo id
  and non-fork head; residual risk accepted by the spec; the security review checks it.
- Zip bombs or oversized artifacts → size checked before download (API size), a byte cap in the adapter, a declared-size
  filter and a real-length check after unzip.
- Merge drift with A (nav, registry, trace.ts, journal, `MemoryPulled` shape, memory table columns) → M1–M4 list each one;
  B touches only the AgentStats block and the CI fields of the shared contract files.
- `Donut.tsx`, `client/src/lib/traceLink.ts` and the new `client/src/components/*` folders are outside the spec's ownership
  table → B-only files; the boundary check `comm -12` would show them only if A touched them too.
- Stats latency with large windows → aggregation stays in SQL (no trace bodies selected); measured in the T4 check.
- Install partially done (commit pushed, PR call fails) → nothing stored; a retry adds a commit to the same branch and
  opens the PR (idempotent `commitFiles`).
- Implementer context size (T2, T3, T4 are large) → wave 2 runs them in parallel on disjoint paths; a cut-off agent is
  resumed with `SendMessage`, not respawned (root INSIGHTS 2026-12-13).

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged (none; post-merge parts named)
- [x] Every P1 AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it (5 implementers, ≤ 3 at once)
- [x] Dependencies form a DAG (T1 → T2, T3, T4, T5)
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths (W2: `server/src/modules/ci/**` · client CI paths ·
  `server/src/modules/agent-stats/**` + client stats paths); the execution brief is present
- [x] Every Acceptance is measurable
- [x] Shared-contract changes are an explicit early task that mirrors the client copy (T1)
