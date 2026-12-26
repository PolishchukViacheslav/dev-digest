# Spec: Export to CI and per-agent stats

<!-- Written by the spec-creator agent. WHAT and WHY only. Every open question was answered by the product owner on
     2026-12-20; the answers are folded into the body and listed under Decisions. -->

| Field | Value |
|---|---|
| Status | Approved (2026-12-20, by the product owner) |
| Owner | Product owner (decisions relayed by the main session) |
| Date | 2026-12-20 · updated 2026-12-26 (review follow-ups: CI-AC39, decisions Q26 and Q27) |
| Packages | server · client · agent-runner (new package, shipped in its own pull request before this one, Q27) · shared contracts (`@devdigest/shared`: server source + client manual copy). reviewer-core is consumed unchanged by B (its memory prompt section is worktree A's). e2e and mcp-server are not touched. |
| Related | Sibling spec `specs/multi-agent-review.md` (worktree A, merges first; same shared table). Reference commits on the upstream remote, ideas only: `0574487` (export to CI), `b37f060` (review config taken from the base branch). Plan to come: `docs/plans/export-to-ci.md`. Retro row: `docs/retros/ledger.md`. |
| AC prefix | CI |

## Existing pipeline (answered before this spec was written)

How review runs worked before this feature, and what was ready but not wired:

- **Runs.** `POST /pulls/:id/review` accepted one `agentId` or `all: true`. It created the `agent_runs` rows up front and
  returned their ids. `run-executor` loaded the diff and the intent once per call, then ran the agents **one after
  another**: a failure of one agent was caught, and the others continued. Live events went over `GET /runs/:id/events`
  (an in-memory bus with a replay buffer); the persisted trace came from `GET /runs/:id/trace`.
- **Manifest, the shared contract.** `AgentManifest` already existed in `@devdigest/shared` (`eval-ci.ts`). The
  reference runner package imports that same schema through a path alias; it does not keep a copy. The runner reads
  exactly one `.devdigest/agents/*.yaml` and validates it with that schema. Nothing in the studio wrote a manifest yet.
- **Result path.** The runner writes `devdigest-result.json` (the `CiResultArtifact` shape) next to the job. The
  workflow uploads it as an artifact. Getting it back into the studio has to be **pull-based**: the studio is local,
  so GitHub cannot call it. The studio lists the workflow runs through the GitHub API, downloads the artifact,
  validates it and writes `agent_runs` with `source = 'ci'`. Before this feature no server code ingested it.
- **Ready but unused.** The tables `ci_installations`, `ci_runs` and `multi_agent_runs`, the column
  `agent_runs.source`, the contracts `CiExport*`, `CiRun`, `CiResultArtifact` and `AgentStats`, and the UI pieces
  `ExportWizardSteps` and `AutoTriggerStatus`.
- **Not wired.** No `ci` server module, no export, CI-runs or stats routes, no export wizard, no CI Runs page, no
  agent CI or Stats tab, and no Agent Performance page.

## Problem & goals

A reviewer agent tuned in the studio runs only on its owner's machine, so a team cannot count on it for every pull request.
Run history also has no per-agent view: nobody can tell which agent earns its cost, because the accept and dismiss
decisions recorded on findings are never aggregated. The building blocks already exist but are not connected:
- the `AgentManifest`, `CiExport*`, `CiRun` and `CiResultArtifact` contracts (`server/src/vendor/shared/contracts/eval-ci.ts:57-163`);
- the `ci_installations` and `ci_runs` tables (`server/src/db/schema/ci.ts:4-26`);
- `agent_runs.source` with the values `local | ci` (`server/src/db/schema/runs.ts:26`, only `local` is ever written);
- the `AgentStats` contract (`server/src/vendor/shared/contracts/observability.ts:96-118`);
- the i18n namespaces `ci` and `agentPerformance`;
- the sidebar keys `/ci-runs` and `/agent-performance` (`client/src/components/app-shell/helpers.ts:40-41`).

No CI module, runner package, stats endpoint or page exists yet.

Goals (observable):
1. An agent goes from the studio into a repository's CI in one wizard. The result is a reviewable pull request on branch
   `devdigest/ci` that carries the manifest, skills, memory, the target's CI file and the bundled runner. GitHub Actions
   is the recommended target. CircleCI, Jenkins and Generic CLI generate their own CI file that runs the same runner.
2. Every pull request in that repository gets the agent's review. With "Fail CI on: Critical", a CRITICAL finding turns
   the "DevDigest Review" check red, and a required check then blocks the merge.
3. For GitHub Actions, the studio pulls each CI result back through the GitHub API, checks that it is authentic, and
   shows it in CI Runs and on the agent's CI tab, linked to the repository, PR and commit SHA.
4. Per-agent stats (runs, findings, accept rate with its denominator, cost, duration, trend) cover local and CI runs
   and never compare agents on unequal task sets without saying so.
5. The implementation stays simple: it reuses the existing tables, contracts, trace drawer and UI kit.

## Non-goals

- Live runs and result ingest for CircleCI, Jenkins and Generic CLI. Their results are not pulled into CI Runs, and they
  are verified by their generated files only (decision Q1).
- A published marketplace action. `uses: devdigest/review-action@v1` in the design is a placeholder only; the
  generated workflow runs the runner shipped in the same PR.
- A push or webhook ingest endpoint. The studio is local-first, and Actions cannot reach `localhost`.
- Reviewing pull requests from forks. They get no secrets, and the job is skipped (see Edge cases about required checks).
- More than one installation per target repository: one agent and one target per repository (decisions Q2, Q1-b).
- Removing an installation from the studio, configuring branch protection or rulesets, and reading or setting
  repository secrets. The wizard never reads a secret value.
- Showing CI runs on the PR page timeline, or triaging CI findings in the studio (decisions Q5, Q6).
- In-progress ("Running") CI runs. Only completed runs are ingested (decision Q12).
- Stats for eval executions. They are not agent runs (as `specs/eval-pipeline.md` says).
- Any change to the multi-run service, run-executor, PR feed, Multi-Agent Review page or memory module (worktree A).

## Users & flows

**Actors.**
- The agent owner in the studio (a single workspace, no roles).
- The maintainer of the target repository. In the live check this is the same person, acting on GitHub.
- A PR author.
- The CI job running agent-runner.
- The studio refresh, which pulls GitHub Actions results.

**User stories** (from the product owner's requirements):
1. As an agent owner, I click **Add to CI** on the agent's CI tab and walk through Target → Preview → Configure → Install,
   so that my tuned agent reviews every PR of a repository.
2. As an agent owner, I see everything that will ship before it ships: manifest, skills, `.devdigest/memory.jsonl`,
   runner and the CI file. I can edit the CI file.
3. As a maintainer, I receive the export as a PR from `devdigest/ci`, never as a direct write to main, so the CI
   configuration is reviewed like any other code.
4. As a maintainer, I choose the triggers and how results are posted. I learn that blocking a merge needs
   "Fail CI on" plus a required status check.
5. As a team, our CI runs the runner shipped in the same PR, with no third-party marketplace action and no secret
   outside the CI system's secret store. On GitHub Actions, CircleCI or Jenkins, or as a plain command.
6. As an agent owner, I see CI runs (repository, PR, agent, verdict, findings, cost, duration, Actions link) in
   **CI Runs** and on the agent's **CI** tab, next to the installations and the "Fail CI on" selector.
7. As an agent owner, I compare agents by runs, cost, duration and accept rate with its denominator, and I see when
   they did not review the same PRs.

**Flow A: export.**
1. CI tab → **Add to CI**.
2. Target: GitHub Actions (recommended), CircleCI, Jenkins or Generic CLI, plus the target repository.
3. Preview: the file list and the content of the selected file. The target's CI file is editable.
4. Configure: triggers (GitHub Actions; other targets show a note instead), "Post results as", the required-check callout.
5. Install: "Open a PR with these files" (default) or "Copy files as a zip".
6. Result: the PR link and a reminder to add `OPENROUTER_API_KEY` to the CI system's secrets.

```mermaid
sequenceDiagram
  participant U as Agent owner (studio UI)
  participant API as Studio API
  participant DB as Postgres
  participant GH as GitHub API
  U->>API: export preview (agent, repo, target, choices)
  API->>DB: read agent, enabled skills, memory entries
  API-->>U: files (runner as path + size only)
  U->>API: install: open PR (choices, edited CI file)
  API->>API: validate manifest (shared AgentManifest) and CI file
  API->>GH: one commit with all files on devdigest/ci
  API->>GH: open or reuse the PR against the default branch
  API->>DB: record installation (PR open, manifest and CI-file versions)
  API-->>U: PR link + reminder to add OPENROUTER_API_KEY
```

**Flow B: CI run and ingest (GitHub Actions).**

```mermaid
sequenceDiagram
  participant A as PR author
  participant GA as GitHub Actions job "DevDigest Review"
  participant R as agent-runner (base commit's .devdigest)
  participant OR as OpenRouter
  participant S as Studio (refresh)
  A->>GA: pull_request opened / synchronize
  GA->>R: run with env only (no PR text in shell)
  R->>GA: fetch PR diff via GitHub API
  R->>OR: prompt: diff, PR text, memory as untrusted data
  OR-->>R: findings, then grounding gate
  R->>GA: post review or comment (exported mode)
  R->>GA: write devdigest-result.json, exit non-zero if gate trips
  GA->>GA: upload artifact (always)
  S->>GA: list completed runs of the installed workflow (user token)
  S->>GA: download devdigest-result artifact
  S->>S: validate schema, repo id, PR, head SHA, run id, not a fork
  S->>S: store agent run (source ci) + CI details + trace
```

On CircleCI, Jenkins and Generic CLI the same runner reviews and posts to the PR on GitHub, and the job exits non-zero
when the gate trips. The result file stays as a build artifact of that system and is not ingested (decision Q1).

**Flow C: stats.** Agents → an agent → **Stats** tab, or sidebar → **Agent Performance**. Both read one stats read
model over local and CI runs. **View** and **View trace** open the agent's Stats tab and the run trace.

**UI states.**

| Screen | Loading | Empty | Error | Degraded / stale |
|---|---|---|---|---|
| CI tab | skeleton rows | "Not in CI yet" (CI-AC25) | ErrorState + Retry (NFR Resilience) | "Update available" on an outdated installation (CI-AC24); "runs not ingested" on non-GitHub targets (CI-AC22) |
| Export wizard | "Generating…" on Preview | no skills: no skill rows; no memory: empty `memory.jsonl` | Install reason shown, wizard stays open (CI-AC7) | the runner bundle has not been built: export refused with a fix (Edge cases) |
| CI Runs | skeleton table | "No CI runs yet" (CI-AC25) | ErrorState + Retry | refresh notice with skipped counts, stored rows still shown (CI-AC19) |
| Stats tab / Agent Performance | skeleton cards | "No agent runs yet" | ErrorState + Retry | accept rate "—" with "no triaged findings" (CI-AC26); comparability caveat (CI-AC33) |

## Design sources & gaps found

| Source | What it shows |
|---|---|
| design ZIP `chrome.jsx` (inventory §0) | Sidebar GLOBAL section: "Memory", "Multi-Agent Review", "Agent Performance" (Activity), "CI Runs" (Workflow). Active item: hover background, 2.5px accent bar, accent icon, weight 600 |
| `screen_agents.jsx` `CITab` (§5) | "CI deployment"; "Active in 2 repos"; "Update CI config"; "Add to CI"; the "Fail CI on" card (helper text, Critical / Warning + / Never); repo rows (repo, CI-system badge, status, time); "Add repository"; empty state "Not in CI yet" |
| `screen_export.jsx` `ExportWizard` (§6) | 720px modal "Export to CI", subtitle "Run <agent> automatically on pull requests", stepper Target → Preview → Configure → Install, footer Back / Continue / Install. Four target cards: GitHub Actions "recommended", CircleCI, Jenkins, Generic CLI. Preview "FILES TO CREATE" plus an "editable" file pane. Configure: trigger chips, "Post results as" radios, required-check callout. Install: "Open a PR with these files" (recommended) / "Copy files as a zip"; "Need help? See the GitHub Action setup docs →" |
| `screen_cizruns.jsx` `ScreenCIRuns` (§7) | "CI Runs", "Agent reviews executed inside CI · not local runs", "auto-refresh on", "Refresh", five filter chips, columns Timestamp · Pull request · Agent · Source · Dur. · Findings · Cost · Status · Trace; empty state "No CI runs yet" + "Set up CI for an agent" |
| `screen_agents.jsx` `StatsTab` (§9) | StatBig cards (TOTAL RUNS (30D) + sparkline, AVG COST / RUN + delta, AVG DURATION, ACCEPT RATE + ring), "Most-used skills", "Most-pulled memory", "Findings by severity" w1–w6, "Findings by category" donut, "Run history" with a local/CI badge and "View trace" |
| `screen_agentperf.jsx` `ScreenAgentPerf` (§12) | Header + "30 days"; summary cards; table Agent · Runs 30d · Avg cost · Avg dur. · Accept ↓ (trend) · Last run · View; row expansion "last 5 runs · avg 6.2s · $0.04"; "Cost breakdown" By agent / By model |
| `client/messages/en/ci.json:70-71` | The existing string "Block merge on findings — Requires a GitHub App" contradicts the design callout "No GitHub App needed". The design text is used |
| `client/src/app/agents/[id]/_components/AgentEditor/constants.ts:11-16` | Today the editor has only the Config, Skills, Context and Evals tabs. Stats and CI are added in the design order |
| `server/src/db/schema/agents.ts` (researched) | `ci_fail_on` ∈ never / critical / warning / any. Agents have a config `version`. There is no slug column |
| `server/src/db/schema/knowledge.ts:8-29` | The `memory` table has scope repo/global/team and `repo_id`, but **no agent column**. Nothing reads or writes it today |
| agent-runner at the upstream runner ref (researched) | A CLI driven by environment variables that needs exactly one manifest. It reads skills, but **does not read `memory.jsonl`**. The artifact holds only counts (no SHA, repo id, run id or model). The PR title goes unwrapped into the task text. Skill slugs are not path-checked. The gate comes from the manifest |

Gaps the design does not cover, and how each is resolved:
- The wizard has no target-repository picker, but Install names a repository. Resolution: a picker on Target, limited to
  imported repositories and preset to the active one → CI-AC1.
- Preview shows the same YAML for every file (a mock artefact), and the runner files are missing from the list.
  Resolution: each file shows its own content, and the runner is listed read-only with its size → CI-AC3.
- Trigger chips are GitHub-specific, and the design does not say what Configure shows for CircleCI, Jenkins or Generic
  CLI. Resolution: a note that pull-request builds are configured in that CI system, with "Post results as" kept →
  CI-AC37.
- CI Runs has no Repository column, no Verdict and no Actions-job link, which the requirement (B9) needs. Resolution:
  show the repository above "#N title", add a Verdict column, and add a GitHub Actions link next to "Trace" → CI-AC20.
- CI Runs lists an "All sources" filter and CircleCI rows, but only GitHub Actions runs are ingested. Resolution: the
  source filter offers the sources present in ingested runs (GitHub Actions) → CI-AC21.
- Accept rate is shown without a denominator on the Stats tab, on Agent Performance and on agent cards (anti-pattern) →
  CI-AC26.
- Agent Performance compares agents with no task-set check → CI-AC33.
- The "Findings by category" donut prefixes "$" to counts → CI-AC28 shows counts.
- A cost delta renders red on the Stats tab and green on Agent Performance for the same sign. Resolution: a lower cost
  is green on both screens (decision Q25) → CI-AC27, CI-AC30.
- Agent icons and colours (Shield / Zap / Lightbulb) do not exist in the data. Resolution: a Cpu icon with a stable
  colour per agent id (decision Q18) → CI-AC30.
- A repo row shows only the last run status. Installation state (setup PR open / merged / closed / manual) and the CI
  file version are not designed → CI-AC22.
- Changing "Fail CI on" does not reach CI until the configuration is exported again, and the design gives no signal →
  CI-AC24 ("Update available").
- The segmented control has no state for `ci_fail_on = any` (settable in Config). Resolution: no segment selected, plus
  a note (decision Q19) → CI-AC23.
- Feedback after a refresh (rejected, expired or missing artifacts) is not designed → CI-AC19 (notice).
- Loading and error states are not designed for any of the four screens → NFR Resilience.
- The Install step has no reminder about `OPENROUTER_API_KEY` → CI-AC5 (reminder text after Install).
- "View", "Trace", "View trace", "Refresh", "Update CI config", "Set up CI for an agent", "Install", "Open a PR with these
  files" and "Copy files as a zip" have no handler in the mock. Each one works in the product → CI-AC5, CI-AC6, CI-AC19,
  CI-AC20, CI-AC24, CI-AC25, CI-AC29, CI-AC30.
- "auto-refresh on" is a label, not a toggle. It stays an indicator (decision Q13) → CI-AC19.
- The subtitle of `client/messages/en/agentPerformance.json` differs from the design. The design text "Which agents earn
  their keep — accept rate is the quality signal" is used → CI-AC30.

Platform facts this spec relies on (confirmed during the live check, DC-12):
- A workflow-file write through the API needs the token's Workflows permission.
- The Actions `GITHUB_TOKEN` cannot APPROVE a pull request.
- A job skipped by its `if:` reports success to a required check.
- A required check is matched by job name.

## Inputs & provenance

| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| Agent config: name, model, provider, system prompt, strategy, `ci_fail_on`, config version | studio user (agents) | export request | trusted (owner-authored) | agent not found: 404, no wizard |
| Enabled linked skills (name, body) | studio user (skills, agent links) | export request | trusted-ish: an imported community skill is untrusted text and stays prompt data | no skill files, `skills: []` in the manifest |
| Memory entries: `repo` scope for the target repository + `global` (scope, kind, content, confidence, sources) | worktree A's memory features | export request | untrusted (derived from findings and user text); published as data | empty `memory.jsonl` (CI-AC15) |
| Target repository + default branch | imported repos | export request | trusted | not selectable (CI-AC1) |
| Target CI system (gha / circle / jenkins / cli) | studio user | export request | trusted (enum) | GitHub Actions (default) |
| Studio GitHub token | studio secrets (`GITHUB_TOKEN`) | export / refresh | secret: never logged, returned or exported | Install refused with a reason (CI-AC7); refresh notice (CI-AC19) |
| Runner bundle | agent-runner built in the studio checkout | build time | trusted | export refused with a fix (Edge cases) |
| Wizard choices: triggers, posting mode, edited CI file | studio user | request time | trusted but validated (allowed triggers, the CI file parses) | defaults: opened + synchronize, GitHub review |
| PR diff, title, body, branch names, comments | PR author via GitHub | CI run time | **untrusted**: data only, never shell, wrapped in the prompt | diff unavailable: run status failed (CI-AC16) |
| `.devdigest/` config in CI (runner, manifest, skills, memory) | GitHub Actions: base commit of the PR; other targets: the checked-out commit (decision Q1-a) | CI run time | trusted only from the base commit (CI-AC11) | base has no runner: review skipped with a notice |
| `OPENROUTER_API_KEY` in CI; on non-GitHub targets also a GitHub token | the CI system's secret store | CI run time | secret | run failed, `missing_api_key` (CI-AC16) |
| Event metadata: repo id, PR number, head SHA, run id | GitHub Actions environment; on other targets the CI system's PR variables or the `--pr` argument | CI run time | trusted (platform); the `--pr` value is validated as a positive integer | not a PR build: review skipped (CI-AC38) |
| `devdigest-result.json` artifact (GitHub Actions) | agent-runner in the target repo | after each CI run | **untrusted at ingest** (a write-access PR author or an edited workflow could forge it) | run skipped and counted (CI-AC19) |
| Workflow run metadata: id, attempt, head SHA, event, workflow path, head repository, PRs, run URL, start time, display title | GitHub API with the studio token | refresh | trusted channel; the display title is untrusted text | refresh notice, nothing written (CI-AC19) |
| Setup-PR state (open / merged / closed) | GitHub API | refresh | trusted | status unchanged |
| Finding triage (`accepted_at` / `dismissed_at`) | studio users (findings accept/dismiss) | any time | trusted | counted as untriaged (CI-AC26) |
| Finding → agent attribution | local reviews (guaranteed by worktree A) | run time | trusted | finding excluded from per-agent stats |
| Local run metrics and traces (skill headings, memory pulled) | run-executor (read only here) | run time | trusted; memory text is display data | the card shows "no data" |

## Contracts (shape level)

Shared shapes live in `@devdigest/shared` (server source). Every change is mirrored to the client copy in the same
commit, then server, client, reviewer-core and agent-runner are typechecked. Ownership follows the table in
**Ownership & boundaries**.

**Changed: `AgentManifest`** (eval-ci.ts, owner B). It is the one schema both the studio and agent-runner validate with;
agent-runner imports it through its path alias and keeps no copy.
`AgentManifest { name: string ≥1, provider (default openrouter; an export always writes openrouter, CI-AC39),
model: string ≥1 (an OpenRouter model id in an export), system_prompt: string,
skills: slug[] (slug = ^[a-z0-9][a-z0-9-]{0,63}$; null/missing → []), strategy: auto|single-pass|map-reduce,
ci_fail_on: never|critical|warning|any (default critical), manifest_version: int ≥ 1 (NEW: the agent config version at
export; optional for older files) }`.
Files: `.devdigest/agents/<slug>.yaml`. The slug comes from the agent name (kebab, ≤ 64 chars). It is stored with the
installation and reused on every update, so a rename never leaves two manifests behind.

**Changed: `CiExportInput`** (body of `POST /agents/:id/export-ci`).
`{ repo: "owner/name" (must be an imported repo without another installation), target: gha | circle | jenkins | cli
(default gha), action: preview | open_pr | zip, post_as: github_review | pr_comment | none (default github_review),
triggers: non-empty subset of [opened, synchronize, reopened] (default [opened, synchronize]; used for gha only),
ci_file_override: string ≤ 64 KB | null (the edited CI file of the chosen target) }`.
The base branch is always the repository's default branch.

**Target CI files.**
- gha: `.github/workflows/devdigest-review.yml`, job "DevDigest Review".
- circle: `.circleci/config.yml`, job `devdigest-review`.
- jenkins: `Jenkinsfile`, stage "DevDigest Review".
- cli: `.devdigest/run-review.sh`, documented command `.devdigest/run-review.sh --pr <number>`, which reads the
  repository and secrets from the environment.

**Changed: `CiFile`**. `{ path, kind: manifest|skill|memory|runner|ci_file, editable: bool (true only for ci_file),
size_bytes: int, contents: string | null (null for runner files in preview) }`.

**Changed: `CiExport`** (response for preview and open_pr; zip returns `application/zip`).
`{ installation: CiInstallation | null (null on preview), files: CiFile[], pr_url: string | null }`.

**Changed: `CiInstallation`**.
`{ id, agent_id, repo, target_type: gha | circle | jenkins | cli, installed_at, status: pr_open | active | pr_closed | manual,
manifest_path, manifest_version: int, ci_file_version: 12-hex (SHA-256 prefix of the shipped CI file),
setup_pr_url: string | null, update_available: bool (agent config version > manifest_version),
runs_ingested: bool (true only for gha), last_run: { status, ran_at } | null }`.

**Changed: `CiResultArtifact`** (`devdigest-result.json`, `schema_version: 2`, ≤ 256 KB). The runner builds every field
from an allow-list. It never contains an environment-variable value.
`{ schema_version: 2,
 provenance: { ci_system: gha | circle | jenkins | cli, repository_id: int | null (required for gha),
 repository: "owner/name", pr_number: int, head_sha: 40-hex, config_sha: 40-hex | null, run_id: int | null and
 run_attempt: int | null (required for gha), agent: string, manifest_version: int | null, skills: slug[], model, provider,
 runner_version: string, dependencies: { reviewer_core: string, node: string } },
 outcome: { status: succeeded | no_findings | failed, error_kind: missing_api_key | llm_error | github_error |
 manifest_invalid | diff_unavailable | internal | null, posted_as: github_review | pr_comment | none,
 verdict: request_changes | comment | approve | null, fail_on, gate_triggered: bool | null, blockers: int | null,
 findings_count, critical, warning, suggestion: int,
 findings: ≤ 50 × { severity, category, title ≤ 200 chars, file, start_line, end_line },
 grounding: { kept: int, dropped: int } | null, tokens_in, tokens_out: int | null, cost_usd: number | null,
 duration_ms: int, memory_pulled: ≤ 10 × { id, scope, kind, text ≤ 500 chars } (the same entry shape as worktree A's
 trace `memory_pulled`), log: ≤ 200 × { t, kind, msg ≤ 500 chars } } }`.
Version-1 artifacts (counts only) are rejected as "unsupported artifact version".

**New: `CiMemoryEntry`** (one JSON line of `.devdigest/memory.jsonl`, owner B). It reuses worktree A's `MemoryKind` and
`MemorySource` read-only.
`{ id, scope: repo | global, kind: MemoryKind, content ≤ 2,000 chars, confidence: 0..1 | null, sources: MemorySource[],
updated_at: ISO-8601 }`. The file holds ≤ 200 lines and ≤ 256 KB.
Selection (decision Q4):
- every `repo`-scope entry of the target repository;
- plus every `global` entry;
- `team` scope excluded;
- no agent filter, because the table has no agent column. If worktree A adds agent attribution, keep this agent's
  entries plus unattributed ones.

**Changed: `CiRun`** (one row of CI Runs and of CI-tab history; GitHub Actions only).
`{ id, run_id (the agent run, used to open its trace), agent_id | null, agent_name, repo: "owner/name", pr_number,
pr_title ≤ 256 chars (untrusted, plain text), head_sha, ran_at (workflow run start), duration_s | null,
status: succeeded | no_findings | failed, error_kind | null, verdict | null, gate_triggered | null,
findings: { critical, warning, suggestion }, findings_count, cost_usd | null, source: gha,
actions_run_url (taken from the GitHub API, never from the artifact) }`.

**New: `CiRefreshResult`** (response of `POST /ci/refresh`).
`{ accepted: int, skipped: { rejected: int, artifact_missing: int, artifact_expired: int, github_error: int },
degraded: bool, message: string | null }`.

**Changed: `RunTrace.config`** (trace.ts, shared by field; B adds these optional fields only, decision Q3).
`+ { commit_sha, config_sha, runner_version, dependencies: record<string,string>, repository, actions_run_url }`.
Worktree A owns its own `RunTrace` and `RunSummary` fields in the same file (`memory_pulled` entry shape with id, scope
and kind; prompt tokens; calls; grounding dropped; suppressed; `RunSummary.multi_run_id`). B does not edit them.
A CI trace uses `source: 'ci'` and `version` = manifest version. It fills `stats`, `memory_pulled` (A's entry shape) and
`log` from the artifact. The prompt text and the diff are not stored for CI runs; they live in GitHub.

**Changed: `AgentStats`** (observability.ts AgentStats block, owner B; `GET /agents/:id/stats?days=30`). The existing
fields are kept; `pending` means untriaged. Additions:
`{ window_days, runs_local, runs_ci, last_run_at | null, runs_by_day: StatPoint[], avg_cost_prev_usd | null,
accept_rate_prev | null, findings_by_week: 6 × { label w1…w6, CRITICAL, WARNING, SUGGESTION },
findings_by_category: { category, count }[], top_skills: ≤ 5 × { name, share 0..1 }, top_memory: ≤ 5 × { text ≤ 120, share },
task_count (distinct repo+PR), run_history: ≤ 20 × AgentRunRow }`.
`AgentRunRow { run_id, ran_at, source: local | ci, repo | null, pr_number | null, tokens | null, cost_usd | null,
findings_count | null, status }`.

**New: `AgentPerformance`** (same block; `GET /agent-performance?days=7|30|90`). Shape as implemented (aligned 2026-12-21; the totals are flattened, same information):
`{ window_days, agents: AgentStatsRow[], comparable: bool, shared_task_count, runs_total, runs_by_day, cost_total_usd | null, cost_total_prev_usd | null, cost_unknown_runs, accept_rate_avg | null, most_active_agent: { agent_id, name, runs, accept_rate | null } | null, cost_by_agent: { label, usd }[], cost_by_model: { label, usd }[] }`.
`AgentStatsRow { agent_id, name, enabled, runs, runs_local, runs_ci, avg_cost_usd | null, avg_duration_ms | null, accepted, dismissed, pending (= untriaged), accept_rate | null, accept_rate_prev | null, cost_usd_prev | null, task_count, last_run_at | null, recent: ≤ 5 × { ran_at, duration_ms | null, cost_usd | null } }`. The client sums the rows' accepted / dismissed / pending for the page-level denominator.

**Definitions.**
- A run is any agent run in the window that is not running.
- Averages use completed runs with a known value. A null cost is unknown: it is never 0 and never summed around.
- The accept rate counts only findings triaged in the studio (decision Q5).
- Weeks and days are UTC buckets.
- A task is a (repository, PR number) pair (decision Q22).

**Other API surface** (paths are indicative; the planner may rename them, but not change the shapes):
- `GET /agents/:id/ci-installations` → `CiInstallation[]`
- `GET /ci/runs?days&agent&repo&status&source` → `CiRun[]` (≤ 200, newest first)
- `POST /ci/refresh` → `CiRefreshResult`

**GitHub port** (server-internal, owner B). It gains read access to a repository's numeric id, the completed runs of one
workflow file, a run's artifacts (with size) and a bounded artifact download. The atomic `commitFiles`, `findOpenPr`
and `openPullRequest` already exist (`server/src/vendor/shared/adapters.ts:143-169`).

## Acceptance criteria

Implementers write no tests in this workflow (DC-5). Verification therefore uses commands against the worktree API
(:3201), UI checks on :3200, the live check on the demo repository (GitHub Actions only), checks of the generated files
for the other targets, and test suites that already exist (agent-runner's upstream suite included).

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| CI-AC1 | P1 | WHEN the user clicks "Add to CI" (CI tab header or empty state) or "Add repository" on an agent's CI tab, the system SHALL open the "Export to CI" modal with subtitle "Run <agent name> automatically on pull requests" at step "Target" of the stepper Target → Preview → Configure → Install, with GitHub Actions selected (badge "recommended") and the target repository picker preset to the active imported repository. | UI check |
| CI-AC2 | P2 | WHILE the Target step is shown, the system SHALL offer CircleCI ("config.yml job"), Jenkins ("Pipeline stage") and Generic CLI ("devdigest review --pr") as selectable target cards next to GitHub Actions, with the selected card outlined in the accent colour. | UI check |
| CI-AC3 | P1 | WHEN the user continues to Preview, the system SHALL list under "FILES TO CREATE" `.devdigest/agents/<slug>.yaml`, one `.devdigest/skills/<slug>.md` per enabled linked skill, `.devdigest/memory.jsonl`, the bundled runner file(s) (path and size only) and the chosen target's CI file (selected by default; `.github/workflows/devdigest-review.yml` for GitHub Actions), and SHALL show the selected file's own content, with only the CI file badged "editable" and accepting edits. | UI check · command: preview response lists these paths and kinds |
| CI-AC4 | P1 | WHILE the Configure step is shown for GitHub Actions, the system SHALL offer the trigger chips "pull_request:opened", "pull_request:synchronize" (both on by default) and "pull_request:reopened" (off), the "Post results as" radios "GitHub review" (default, "recommended"), "PR comment" and "None (exit code only)", and the callout "To block merges: set Fail CI on (CI tab) so the run exits non-zero, then add a required status check in the repo's GitHub branch protection. No GitHub App needed.", and SHALL generate the workflow from the current choices. | UI check · command: the preview workflow's `on.pull_request.types` and posting mode match the choices |
| CI-AC5 | P1 | WHEN the user chooses "Open a PR with these files" and clicks "Install", the system SHALL write every Preview file (the CI file as edited) in one commit on branch `devdigest/ci` based on the repository's default branch, open a pull request titled "Add DevDigest CI review" against the default branch or reuse the open one from `devdigest/ci`, leave the default branch untouched, and show the PR link with the reminder to add `OPENROUTER_API_KEY` to the CI system's secrets. | live check (DC-12: one commit, all files, base untouched) |
| CI-AC6 | P2 | WHEN the user chooses "Copy files as a zip" and clicks "Install", the system SHALL download one zip with exactly the Preview files (the CI file as edited) at their repository paths and record the installation with status "Manual". | UI check · command: `unzip -l` lists the Preview paths |
| CI-AC7 | P2 | IF the edited CI file does not parse (YAML for GitHub Actions and CircleCI; `bash -n` for Generic CLI), the repository already has an installation, or a GitHub call fails during Install (for example the token lacks the Workflows permission, a branch is protected, or the network fails), THEN the system SHALL show the reason in the Install step, keep the wizard open with the user's choices and edits, and store no installation. | UI check with a read-only token and with a second agent on the same repo · command: installations unchanged |
| CI-AC8 | P1 | The system SHALL validate the manifest with the single shared `AgentManifest` schema on both ends (the studio before writing `.devdigest/agents/<slug>.yaml`, agent-runner before reviewing), with no second definition of that schema in agent-runner. | command: `git grep -nE "AgentManifest = z" -- agent-runner server/src` shows only the shared contract · existing runner test for an invalid manifest |
| CI-AC9 | P1 | The generated GitHub Actions workflow SHALL run the review with the runner bundled under `.devdigest/runner/` of the same repository, trigger only on `pull_request` with the configured types (never `pull_request_target`), declare exactly `permissions: contents: read` and `pull-requests: write`, and skip the review job for pull requests whose head repository is a fork. | command: grep on the generated workflow · live check |
| CI-AC10 | P1 | The generated GitHub Actions workflow SHALL reference only `actions/*` actions, each pinned to a full 40-character commit SHA, set `timeout-minutes` ≤ 15 on the job, expose `OPENROUTER_API_KEY` only as `${{ secrets.OPENROUTER_API_KEY }}` in the review step's environment, and pass PR data to the runner only through environment variables, never placing PR title, body, branch names or comment text inside a `run:` command. | command: `grep -E 'uses:' … \| grep -vE '@[0-9a-f]{40}'` is empty; no `${{ github.event.pull_request.(title\|body\|head.ref)` inside `run:`; no `devdigest/review-action` |
| CI-AC11 | P1 | WHEN the GitHub Actions review job runs on a pull request, the workflow SHALL execute only the `.devdigest/` content (runner, manifest, skills, memory) of the pull request's base commit, so a pull request cannot change the reviewer, its gate or its memory for its own review. | live check: a PR that sets `ci_fail_on: never` in its own manifest is still gated by the base value |
| CI-AC12 | P1 | WHEN a CI review ends with at least one grounded finding at or above the manifest's `ci_fail_on` severity, the runner SHALL exit non-zero so the "DevDigest Review" check fails, and with no such finding or with `ci_fail_on: never` it SHALL exit 0. | live check (DC-12: required check red on a CRITICAL PR) · existing runner tests |
| CI-AC13 | P1 | The runner SHALL publish the result in the exported posting mode: for "GitHub review", one PR review with verdict REQUEST_CHANGES when the gate triggers and COMMENT otherwise, with inline comments on grounded lines; for "PR comment", one PR comment; for "None", nothing. | live check · existing runner tests |
| CI-AC14 | P1 | WHEN the runner reviews a pull request and `.devdigest/memory.jsonl` holds valid entries, the runner SHALL pass at most 10 entries (≤ 2,000 tokens) of scope repo or global, ranked by overlap with the changed file paths and diff identifiers, then confidence, then recency, to the reviewer as untrusted data in the prompt's memory block, and SHALL list them as memory pulled in the result artifact. | live check: artifact `memory_pulled` and the CI trace show the entries · command: the runner run log line "memory: n of m entries" |
| CI-AC15 | P2 | WHEN the wizard generates `.devdigest/memory.jsonl`, the system SHALL write one `CiMemoryEntry` JSON line per `repo`-scope entry of the target repository and per `global` entry, at most 200 lines and 256 KB, and SHALL write an empty file when there is none. | command: preview content parses line by line against `CiMemoryEntry`; counts match a SQL count on `devdigest_ci` |
| CI-AC16 | P1 | WHEN the runner ends (after a review, a triggered gate or an error), it SHALL write `devdigest-result.json` that validates against the shared `CiResultArtifact` schema, holds the provenance (CI system, repository id and name, PR number, head commit SHA, run id, manifest version, model, provider, runner and dependency versions) and the outcome (status, error kind, verdict, gate, findings, tokens, cost, duration), and contains no secret value, and the GitHub Actions workflow SHALL upload it even when the job fails. | live check: download the artifact, validate it, `grep -c 'sk-or-'` = 0 · existing runner tests |
| CI-AC17 | P1 | WHEN a refresh finds a completed `pull_request` run of an installation's `.github/workflows/devdigest-review.yml` started after the installation was recorded, the system SHALL accept its `devdigest-result` artifact only if the artifact validates against `CiResultArtifact` and its repository id, PR number, head commit SHA and run id equal the values the GitHub API reports for that run, and the run's head repository is the installation's repository. | command: refresh against the demo repo, then a tampered copy of the artifact (different SHA) is rejected by the same validation · log line: `reason=sha_mismatch` |
| CI-AC18 | P1 | WHEN an artifact is accepted, the system SHALL store exactly one CI run for that GitHub Actions run: an agent run with source `ci`, attributed to the installation's agent, carrying repository, PR number, head commit SHA, the workflow run's start time, duration, tokens, cost, findings by severity, verdict and the Actions run link, plus a trace whose configuration records source CI, manifest version, model, provider, head commit SHA and runner and dependency versions. | command: refresh twice, row count unchanged; `GET /ci/runs` and the run's trace show the fields |
| CI-AC19 | P2 | WHEN a refresh is triggered (a "Refresh" click, every 60 s while CI Runs is open and visible with the "auto-refresh on" indicator shown, or once when an agent's CI tab opens), the system SHALL ingest new completed runs of every GitHub Actions installation, update each installation's setup-PR status, update the shown data without a page reload, and show a notice with the number of runs skipped per reason. | UI check · command: `POST /ci/refresh` returns `CiRefreshResult` |
| CI-AC20 | P1 | WHEN the user opens CI Runs, the system SHALL list the workspace's ingested CI runs newest first with Timestamp, the repository and "#<number> <title>", Agent, Source ("GitHub Actions"), Dur., Findings (per-severity icon counts, "—" when none), Cost ("—" when unknown), Verdict, Status ("Succeeded", "No findings", "Failed"), a "Trace" link that opens the run's trace, and a link to the GitHub Actions run. | UI check after DC-12 |
| CI-AC21 | P2 | WHEN the user changes a CI Runs filter (period: "Last 7 days" (default), 30 days, 90 days; agents; repos; statuses; sources present in the ingested runs), the system SHALL show only the matching runs and keep the filters in the page URL. | UI check: reload keeps the filters |
| CI-AC22 | P1 | WHILE an agent has at least one CI installation, its CI tab SHALL show the heading "CI deployment", the badge "Active in N repos" (N = installations whose setup PR is merged or that were installed manually), the buttons "Update CI config" and "Add to CI", the "Fail CI on" card (helper text "Exit non-zero when a finding at or above this severity lands. Pair with a required status check to block merges."; Critical / Warning + / Never), one row per installation (repository, CI-system badge, status PR open / Active / PR closed / Manual, CI file version, and the last CI run status and relative time for GitHub Actions or "runs not ingested" for other targets), the dashed "Add repository" button, and the agent's 20 most recent CI runs. | UI check |
| CI-AC23 | P1 | WHEN the user selects "Critical", "Warning +" or "Never" under "Fail CI on", the system SHALL save the agent's `ci_fail_on` as `critical`, `warning` or `never` at once (an agent set to `any` in Config shows no segment selected and the note "Currently: any severity (set in Config)"), so the next exported manifest carries the new value. | UI check · command: `GET /agents/:id` shows the value; the preview manifest carries it |
| CI-AC24 | P2 | WHEN the agent's config version is newer than an installation's manifest version, the CI tab SHALL mark that installation "Update available", and "Update CI config" SHALL open the Export wizard for that installation's repository and target, whose Install adds a commit to the open `devdigest/ci` pull request, or, when none is open, resets `devdigest/ci` to the default-branch head and opens a new one. | UI check after changing "Fail CI on" · live check |
| CI-AC25 | P2 | WHILE an agent has no CI installation, its CI tab SHALL show the empty state "Not in CI yet" / "Deploy this agent to run automatically on every pull request in a repo's CI pipeline." with "Add to CI"; and WHILE the workspace has no CI run, CI Runs SHALL show "No CI runs yet" / "Once you export an agent to CI, every automated review shows up here." with "Set up CI for an agent", which opens the CI tab of the first enabled agent (the Agents list when there is none). | UI check on a fresh `devdigest_ci` DB |
| CI-AC26 | P1 | The system SHALL compute an agent's accept rate as accepted ÷ (accepted + dismissed) over the findings attributed to that agent and triaged in the studio in the selected period, and SHALL display it everywhere together with its denominator labelled "triaged in studio" and the untriaged count (for example "78% · 39/50 triaged in studio · 12 untriaged"), or "—" with "no triaged findings" when the denominator is 0. | command: compare `GET /agents/:id/stats` with a SQL count on `devdigest_ci` · UI check |
| CI-AC27 | P2 | WHEN the user opens an agent's Stats tab, the system SHALL show for the last 30 days, over local and CI runs together, "TOTAL RUNS (30D)" with a daily sparkline, "AVG COST / RUN" with its change against the previous 30 days (green when lower, red when higher), "AVG DURATION" in seconds, and "ACCEPT RATE" with the score ring and its denominator (CI-AC26). | UI check · command: stats response |
| CI-AC28 | P2 | WHEN the Stats tab loads, the system SHALL show "Most-used skills" (share of runs whose trace records each skill, top 5), "Most-pulled memory" (share of runs whose trace pulled each memory entry, top 5, or "No memory pulled yet"), "Findings by severity" as 6 weekly stacked bars w1–w6 (Critical / Warning / Suggestion, count on hover) and "Findings by category" as a donut whose legend shows counts, not currency. | UI check |
| CI-AC29 | P2 | WHEN the Stats tab loads, the system SHALL list the agent's 20 most recent runs (no pagination) under "Run history" with Timestamp, PR, Tokens, Cost, Findings, a Source badge "local" (grey) or "CI" (amber), and a "View trace" link that opens that run's trace. | UI check: one local and one CI row open their traces |
| CI-AC30 | P1 | WHEN the user opens Agent Performance, the system SHALL show the header "Agent Performance" / "Which agents earn their keep — accept rate is the quality signal" with a period selector (7 / 30 / 90 days, default "30 days"); the summary cards TOTAL RUNS with sparkline, TOTAL COST with its change against the previous period (green when lower), AVG ACCEPT RATE (pooled accepted ÷ triaged, with ring and denominator) and MOST-ACTIVE AGENT ("<n> runs · <x>% accept"); and one row per agent (Cpu icon tile in a stable per-agent colour) with runs, avg cost, avg duration, accept rate (sorted descending, with denominator and a trend arrow against the previous period), last run and a "View" link to that agent's Stats tab. | UI check · command: `GET /agent-performance?days=30` |
| CI-AC31 | P2 | WHEN the user clicks or presses Enter on an agent row in Agent Performance, the system SHALL toggle a line with that agent's sparkline, "last 5 runs · avg <s>s · $<cost>" and its local and CI run counts. | UI check (mouse and keyboard) |
| CI-AC32 | P2 | WHEN Agent Performance loads, the system SHALL show "Cost breakdown" with a "By agent" donut and a "By model" donut of the period's known costs, a "Deleted agent" slice for runs whose agent no longer exists, and a note with the number of runs of unknown cost, never counted as $0. | UI check · command: response totals |
| CI-AC33 | P1 | IF two or more agents shown on Agent Performance did not review the same set of (repository, PR) tasks in the period, THEN the system SHALL show a caveat above the table with the number of tasks each agent reviewed and how many all of them share, stating that their rates are not directly comparable. | UI check · command: `comparable=false`, `shared_task_count` |
| CI-AC34 | P2 | The system SHALL list "Agent Performance" (Activity icon, `/agent-performance`) and "CI Runs" (Workflow icon, `/ci-runs`) in the sidebar GLOBAL section and mark each active on its page. | UI check (also after the merge with A, DC-10) |
| CI-AC35 | P3 | WHERE an agent has runs in the last 30 days, its card in the Agents list SHALL show "<n> runs · <x>% accept · $<avg> avg" with the denominator from CI-AC26, and the accept rate green at ≥ 60% and amber below. | UI check |
| CI-AC36 | P2 | WHEN the user opens "Trace" on CI Runs or "View trace" for a CI run, the system SHALL show the run's trace with Source "CI", manifest version, model, provider, short head commit SHA, runner and dependency versions and a link to the GitHub Actions run, followed by the run's stats, memory pulled and runner log. | UI check after DC-12 (after B is updated from A, which provides the shared drawer) |
| CI-AC37 | P2 | WHEN the user selects CircleCI, Jenkins or Generic CLI as the target, the system SHALL use `.circleci/config.yml`, `Jenkinsfile` or `.devdigest/run-review.sh` (documented command `.devdigest/run-review.sh --pr <number>`) as the editable CI file in Preview, and on Configure SHALL replace the trigger chips with a note that pull-request builds are chosen in that CI system, keeping "Post results as" and the required-check callout. | UI check for each target · command: preview response per target lists the CI file |
| CI-AC38 | P2 | The generated CircleCI, Jenkins and Generic CLI files SHALL run the same bundled runner under `.devdigest/runner/` and nothing else. They SHALL take `OPENROUTER_API_KEY` and the GitHub token only from that system's secret store or the caller's environment, never writing them in the file. They SHALL pass the repository and the PR number to the runner only through environment variables, validated as `owner/name` and a positive integer, and skip the review on non-PR builds. They SHALL keep the runner's exit code as the job result and keep `devdigest-result.json` as a build artifact of that system. | command on the generated files: runner path present; no secret literal (`sk-or-`, `ghp_`); no PR title, body or branch text interpolated; `bash -n .devdigest/run-review.sh`; `.devdigest/run-review.sh --pr abc` exits non-zero with a usage message; `circleci config validate` when the CircleCI CLI is installed. Not live-checked (decision Q1) |
| CI-AC39 | P1 | WHEN the system builds the manifest for an export, it SHALL write provider `openrouter` and the agent's model as an OpenRouter model id, whatever provider the agent uses in the studio, so the Preview, the committed manifest and the CI run name the same provider and model. | test: `server/test/ci-domain.test.ts` manifest cases for OpenRouter, Anthropic and OpenAI agents · test: `server/test/ci-export-service.test.ts` Preview of an Anthropic agent shows `provider: openrouter` and an `anthropic/…` model |

Count: 39 criteria (21 P1, 17 P2, 1 P3). CI-AC39 was added after the review of 2026-12-26.

## Non-functional

| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency, studio | Stats tab response p95 ≤ 500 ms with ≤ 5,000 runs per agent in the window. Agent Performance p95 ≤ 800 ms with ≤ 20 agents and ≤ 20,000 runs. `GET /ci/runs` p95 ≤ 300 ms for ≤ 200 rows. Preview ≤ 2 s. Install ≤ 20 s end to end | command: `curl -w '%{time_total}'` ×20 on :3201 with seeded runs |
| Refresh | ≤ 15 s for ≤ 5 installations and ≤ 10 new runs. Concurrent refreshes never duplicate a run (CI-AC18) | command: time `POST /ci/refresh` |
| GitHub API calls | Install ≤ 8 calls. Refresh ≤ 1 run listing per GitHub Actions installation + 2 calls per new run (+1 setup-PR check while PR open). Auto-refresh every 60 s stays ≤ 300 calls/h for 5 idle installations (PAT limit 5,000/h) | log line per refresh with call count |
| Payload / volume | Preview response ≤ 512 KB (runner content excluded). Runner bundle ≤ 5 MB. Zip ≤ 6 MB. Artifact JSON ≤ 256 KB; artifact download ≤ 1 MB and ≤ 1 MB unpacked, else rejected. `memory.jsonl` ≤ 200 lines / 256 KB. CI Runs ≤ 200 rows per response. Run history 20 rows. CI log ≤ 200 lines × 500 chars. ≤ 50 findings per artifact | command: sizes of the preview, zip and artifact |
| CI job | GitHub Actions `timeout-minutes` ≤ 15. Target p50 ≤ 2 min on the demo PR | live check: Actions run duration |
| LLM cost | The studio makes **no LLM call** for export, ingest or stats. CI makes one review per PR event (opened / synchronize / reopened) at the agent's usual cost, with no extra calls; memory block ≤ 2,000 tokens. The demo cost is recorded in the ledger (DC-11) | artifact `cost_usd` · ledger row |
| Security: CI files | GitHub Actions: `pull_request` only; `contents: read` + `pull-requests: write`; actions pinned to full SHAs; fork PRs skipped; `.devdigest/` from the base commit; PR text never in shell (CI-AC9 to CI-AC11). CircleCI, Jenkins and CLI: secrets from the system's store; PR number validated; PR text never in shell (CI-AC38). Base-commit isolation is guaranteed for GitHub Actions only (decision Q1-a) | command + live check |
| Security: secrets | `OPENROUTER_API_KEY` only in the CI system's secret store. Never in the manifest, artifact, job log, trace, studio DB or studio logs. The studio token is never returned, exported or logged. The wizard never reads a secret | live check: grep the job log, artifact and trace for the key prefix → 0 hits |
| Security: untrusted data | Diff, PR title, body, branch names, comments and memory reach the model only as wrapped untrusted data (reviewer-core `wrapUntrusted` + `INJECTION_GUARD`; grounding gate mandatory). Artifact text (titles, log, agent name) is stored and rendered as plain text, never as markup, and is length-capped. Links shown in CI Runs come only from the GitHub API. Skill slugs are path-safe (`AgentManifest` slug pattern) | command: an artifact with `<script>` in a title renders as text · existing runner tests |
| Security: tenancy | Every CI and stats read and write is scoped to the caller's workspace. An ingested run lands in its installation's workspace | command: cross-workspace id → 404 |
| Observability | Export logs `{agent_id, repo, target, action, file_count, outcome}` without file contents. Refresh logs `{installations, runs_seen, accepted, skipped_by_reason, github_calls, duration_ms}` without artifact content or tokens | log line |
| Resilience | Every new screen shows a skeleton while loading and the kit ErrorState with "Retry" on failure. A failed card or section never blanks the page. GitHub being down only produces the refresh notice | UI check with the API stopped |
| Accessibility / i18n | All new text goes through `messages/en/*.json` (no braces or angle-bracket words in plain text). The wizard closes on Escape and keeps focus inside. Stepper, target cards, segmented control, filters, row expansion and links are keyboard-reachable with visible focus. Sparklines and donuts have a text equivalent (value list or aria label). Colour is never the only signal (badges keep their text) | UI check by keyboard · `pnpm lint` (Biome a11y) |

## Edge cases & failure modes

| Case | Expected behaviour | Covered by |
|---|---|---|
| The runner bundle is not built in the studio checkout | Preview and Install are refused with "Runner bundle missing: build agent-runner first". No PR is opened | CI-AC7 (reason shown, nothing stored) |
| A second agent, or the same agent with another target, is exported to a repository that already has an installation | Blocked with a message naming the installed agent and target | CI-AC7 · decisions Q2, Q1-b |
| The agent is renamed after export | Updates reuse the stored manifest path; no second manifest appears | Contracts (`manifest_path`) · CI-AC24 |
| A skill is unlinked after export | The old skill file stays in the repo, unused; the runner loads only the skills in the manifest | accepted: harmless, file deletion is out of scope |
| Configure is changed after the CI file was edited by hand | The CI file is regenerated from the choices and the wizard says manual edits were replaced; Back returns to Preview | CI-AC4 · decision Q16 |
| Memory contains sensitive text and the target repo is public | `memory.jsonl` is shown verbatim in Preview before Install; the user decides | CI-AC3 · accepted: user-visible before publishing |
| Token lacks Contents / Pull requests / Workflows write, or Actions read | Install or refresh reports GitHub's reason, naming the permission; no probe beforehand. Nothing is stored | CI-AC7 · CI-AC19 · decision Q8 |
| `devdigest/ci` exists but has no open PR (the earlier one was merged or closed) | The branch is reset to the default-branch head, then committed and a new PR opened | CI-AC24 · decision Q21 |
| Install is double-clicked | The button is disabled while pending. A second export only adds a commit to the same PR | CI-AC5 |
| The setup PR itself runs the GitHub Actions workflow | The base has no runner yet: review skipped with a job notice; the job succeeds | CI-AC11 |
| A PR changes `.devdigest/` or the CI file | GitHub Actions uses the base config; those paths are excluded from the reviewed diff | CI-AC11 · accepted: no extra notice in the review body this time |
| A PR on CircleCI or Generic CLI changes `.devdigest/` | Those targets run the checked-out `.devdigest/`, so the PR can change its own reviewer. The generated file's header comment says so and points to GitHub Actions for that protection. Jenkins restores `.devdigest/` from the target branch before the runner starts (a same-repository PR can still edit the Jenkinsfile itself) | CI-AC38 · decision Q1-a |
| A same-repo PR edits the workflow to skip review or upload a forged artifact | Residual risk: people with write access can change CI. The setup PR and any CI-file change need human review. Ingest still binds the artifact to its own run, SHA and PR | CI-AC17 · accepted: write access is already trusted |
| A fork PR on GitHub Actions | Job skipped and no secrets given. A skipped job satisfies a required check, so fork PRs are not gated | CI-AC9 · Non-goal (fork review) |
| A fork PR on CircleCI | Relies on CircleCI's default of not passing secrets to forked pull-request builds; the review then fails as `missing_api_key` | CI-AC16 · accepted: the CI system's fork policy applies; documented in the setup docs |
| A fork PR on Jenkins | Jenkins binds `credentials()` to every build, forks included, so the generated Jenkinsfile skips the stage when `CHANGE_FORK` is set (decided before the credentials are bound). Pull requests from branches of the same repository run with the credentials bound; the Jenkinsfile header says so, and `.devdigest/` is restored from `origin/$CHANGE_TARGET` before the runner starts | CI-AC38 · accepted: anyone who can push a branch can already change CI |
| A non-PR build on CircleCI or Jenkins, or a Generic CLI call without a valid `--pr` | Review skipped (non-PR build, exit 0) or a usage error (invalid `--pr`, non-zero exit) | CI-AC38 |
| `OPENROUTER_API_KEY` is not set | Runner fails early, artifact `status=failed, error_kind=missing_api_key`, job red (fail closed). CI Runs shows "Failed" for GitHub Actions | CI-AC16 · CI-AC20 · decision Q7 |
| LLM error or timeout; diff too large for the GitHub API | Artifact `failed` (`llm_error` / `diff_unavailable`), nothing posted, non-zero exit (fail closed) | CI-AC16 · decision Q7 |
| `memory.jsonl` is missing, empty or has malformed lines | Malformed lines are skipped and counted in the log; the review goes on without or with less memory | CI-AC14 |
| The manifest is invalid, or a skill slug is not a plain slug | The runner stops, artifact `manifest_invalid`, non-zero exit | CI-AC8 · CI-AC16 |
| An artifact is missing, expired (retention) or larger than 1 MB, or a zip unpacks above 1 MB | Run skipped, counted under its reason, nothing written | CI-AC19 |
| An artifact fails the schema, is version 1, or its repo id / PR / SHA / run id mismatch, or it comes from a fork | Rejected and counted; log line with run id and reason, no content | CI-AC17 · CI-AC19 |
| A run was cancelled (superseded push) or is in progress | Not ingested | Non-goal · decision Q12 |
| A re-run attempt of an already-ingested run | Ignored; one record per run id, and the attempt present at the first ingest wins | CI-AC18 · decision Q11 |
| Refresh and auto-refresh overlap | Exactly one record per run | CI-AC18 |
| GitHub is down or rate-limited during refresh | Degraded notice; stored rows stay; nothing partial is written | CI-AC19 |
| The artifact's `agent` name differs from the agent (renamed) | Attributed to the installation's agent; the name is informational | CI-AC18 |
| The agent was deleted | Installation removed. Its CI runs stay with agent "—" and count in totals as "Deleted agent" | CI-AC32 |
| The agent has `ci_fail_on = any` | No segment selected and the note "Currently: any severity (set in Config)" is shown | CI-AC23 · decision Q19 |
| No triaged findings | Accept rate "—" with "no triaged findings" | CI-AC26 |
| A run cost is unknown (null) | Excluded from averages and totals and counted in a note, never $0 | CI-AC32 · Contracts (definitions) |
| Only one agent has runs | No comparability caveat | CI-AC33 |
| Memory not yet pulled by any run (before A merges) | "No memory pulled yet" | CI-AC28 |
| Untrusted text (PR title, finding title, log line) contains markup | Rendered as plain text | NFR Security: untrusted data |

## Ownership & boundaries

**Owned by worktree B.** These are new, or changed only by B. Exact file layout inside each area is the planner's call.

| Area | Paths |
|---|---|
| Runner package (new; checked out from the upstream runner ref as a separate first commit, then adapted) | `agent-runner/**` |
| CI server module (new) with its routes, export, CI-file generation for all four targets, ingest and the read-only memory query | `server/src/modules/ci/**` |
| Per-agent stats read model (new server module; name chosen by the planner) | its own new directory under `server/src/modules/` |
| CI tables and B's migration | `server/src/db/schema/ci.ts` · B's new migration SQL + snapshot + journal entry |
| GitHub port additions (read Actions runs and artifacts, repository id) | `server/src/vendor/shared/adapters.ts` (GitHub port only) + client mirror · `server/src/adapters/github/**` · the GitHub mock in `server/src/adapters/mocks.ts` |
| CI Runs page | `client/src/app/ci-runs/**` |
| Agent Performance page | `client/src/app/agent-performance/**` |
| Agent Editor CI and Stats tabs | `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `AgentEditor.tsx` and new tab folders under it |
| Agent cards stats line (P3) | `client/src/app/agents/_components/AgentCard/**` |
| Client data layer for CI and stats (new files only) | `client/src/lib/queries/*` and `client/src/lib/hooks/use*` files for CI, installations, CI runs, agent stats, agent performance |
| UI text | `client/messages/en/ci.json`, `client/messages/en/agentPerformance.json`, the `editor.tabs.stats` / `editor.tabs.ci` keys in `client/messages/en/agents.json` |
| Docs | the `agent-runner/` row in the root `CLAUDE.md` map; the setup section of the agent-runner README (decision Q17) |

**Shared contracts and who may change them** (identical table in `specs/multi-agent-review.md`; the extra rows after the
brief's ten were accepted in decision Q3):

| Shared item | Owner (may change) | Other side |
|---|---|---|
| `server/src/vendor/shared/contracts/observability.ts` — MultiAgentRun, AgentColumn, Conflict, ConflictTake, Curator* | A | B reads only |
| same file — AgentStats block | B | A does not touch |
| `server/src/vendor/shared/contracts/knowledge.ts` — Memory* | A | B reads (memory export) |
| `server/src/vendor/shared/contracts/eval-ci.ts` — AgentManifest, CiExport*, CiRun, CiResultArtifact, CiInstallation | B | A does not touch |
| `server/src/vendor/shared/contracts/platform.ts` — RunRequest (agent subset) | A | — |
| client mirror `client/src/vendor/shared/**` | same owner as the server file | mirrored in the same commit |
| `client/src/vendor/ui/nav.ts` (sidebar GLOBAL section) | SHARED: A adds Memory + Multi-Agent Review; B adds Agent Performance + CI Runs | expected merge conflict, resolved when B is updated from A; nav checked separately after the first merge |
| `server/src/modules/index.ts` (module registration) | SHARED: each side adds its own modules | expected merge conflict |
| DB migrations (`server/src/db/migrations`, journal) | A creates the next migration number first; B creates its own and REGENERATES it after it is updated from A | expected conflict on the journal |
| Agent Editor (client) | A: header Run Review picker only · B: new "CI" and "Stats" tabs | different files where possible |
| `server/src/vendor/shared/contracts/trace.ts` | SHARED by field: A adds `RunSummary.multi_run_id` and the `RunTrace` fields listed in Contracts; B adds CI fields (manifest version, commit SHA, dependencies, source) | expected conflict, resolved when B is updated from A |
| `server/src/vendor/shared/contracts/review-api.ts` — `ReviewRunResponse.multi_run_id` | A | B reads only |
| `reviewer-core/src/prompt.ts` memory section | A | B consumes through agent-runner |
| `INSIGHTS.md`, `server/INSIGHTS.md`, `client/INSIGHTS.md` | SHARED append-only | expected conflict, keep both sides' lines |
| Run-trace drawer (client) | A moves it to a shared location | B wires its CI "Trace" / "View trace" links to it after updating from A |
| GitHub port, adapter and mock additions (`server/src/vendor/shared/adapters.ts`, `server/src/adapters/github/**`, `server/src/adapters/mocks.ts`) | B | A does not touch (Reply to author reuses the existing comment capability) |
| `client/messages/en/agents.json` — the two new tab-label keys | B | A does not touch |
| Root `CLAUDE.md` — the `agent-runner/` row | B | A does not touch |

**Worktree B must not touch:**
- `server/src/modules/reviews/**`, including run-executor, the multi-run service and the run and findings routes;
- `server/src/modules/pulls/**` (PR feed);
- worktree A's memory module;
- `server/src/db/schema/runs.ts` and `server/src/db/schema/knowledge.ts` (CI details live on B's own tables; `agent_runs` gets rows, not columns);
- `client/src/app/repos/[repoId]/pulls/**` (PR page) and the Multi-Agent Review page;
- `client/src/app/agents/[id]/page.tsx` (agent header);
- `reviewer-core/**` (consumer only);
- applied migrations.

**Runtime isolation.**

| | A | B |
|---|---|---|
| Worktree dir | `../devdigest-review` | `../devdigest-ci` |
| Postgres DB (same container) | `devdigest_review` | `devdigest_ci` |
| API port / web port | 3101 / 3100 | 3201 / 3200 |
| Clone dir | `~/.devdigest/workspace-review` | `~/.devdigest/workspace-ci` |

The main checkout's DB `devdigest` and ports 3000/3001 are not used. The studio GitHub token and OpenRouter key may be
shared (same user). The demo repository is used only by B.

## Merge order & verification commands

1. **A merges first.** A adds the per-agent finding attribution that B's stats read, the memory prompt section that
   agent-runner consumes, and the shared trace drawer.
2. **B is updated from the new main** (the owner's git step). Only the expected conflicts are resolved: `nav.ts`,
   `server/src/modules/index.ts`, the migration journal, `trace.ts` and the INSIGHTS files.
3. **B regenerates its migration.** Delete B's migration SQL, its snapshot and its journal entry, run `pnpm db:generate`,
   and review the SQL. Never renumber by hand.
4. **B wires the shared trace drawer** and adds the CI provenance rows to it. Then B's checks are repeated (below), and
   B's PR (stacked on A) is merged.
5. **Full product check on main.** Both features are checked, and the nav is checked separately (DC-10).

Commands (run inside `../devdigest-ci`):

```sh
# Isolation (once)
docker exec devdigest-postgres psql -U devdigest -c 'CREATE DATABASE devdigest_ci'
cd server && DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci pnpm db:migrate \
  && DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci pnpm db:seed
DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci API_PORT=3201 WEB_PORT=3200 \
  DEVDIGEST_CLONE_DIR=$HOME/.devdigest/workspace-ci pnpm dev
cd client && NEXT_PUBLIC_API_BASE=http://localhost:3201 pnpm exec next dev -p 3200

# Package checks
cd reviewer-core && npm ci && npm run typecheck && npm test
cd agent-runner && pnpm install --frozen-lockfile && npm run typecheck && npm test && pnpm build   # decision Q9
cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check
cd server && DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_ci pnpm exec vitest run .it.test
cd client && pnpm typecheck && pnpm lint && pnpm test
cd evals && pnpm install && pnpm eval:quality && pnpm eval:workflow   # CLAUDE.md files changed (agent-runner/, root map)

# Boundary check (P7): output must be a subset of the shared table above
comm -12 <(git -C ../devdigest-review diff --name-only main...HEAD | sort) \
         <(git -C ../devdigest-ci diff --name-only main...HEAD | sort)

# Generated CI file checks (preview files saved to a temp folder, one per target)
grep -c 'pull_request_target' devdigest-review.yml                          # 0
grep -E '^\s*-?\s*uses:' devdigest-review.yml | grep -vE '@[0-9a-f]{40}'    # empty
grep -c 'devdigest/review-action' devdigest-review.yml                      # 0
grep -lE 'sk-or-|ghp_' config.yml Jenkinsfile run-review.sh                 # empty
grep -c '.devdigest/runner/' config.yml Jenkinsfile run-review.sh           # ≥ 1 each
bash -n run-review.sh && ! bash run-review.sh --pr abc                       # syntax ok; invalid PR rejected
command -v circleci >/dev/null && circleci config validate config.yml       # when the CircleCI CLI is installed
```

## Delivery checks

Process items. They are not EARS criteria; the plan-verifier checks them as a list.

| # | Check | Rows |
|---|---|---|
| DC-1 | This spec is written by spec-creator and holds user stories, ACs, owned directories, shared contracts with owners, merge order and verification commands | P3, H4 |
| DC-2 | Spec and plan keep the implementation simple (reuse tables, contracts, trace drawer, kit; no new infrastructure) | P4 |
| DC-3 | `agent-runner/` comes in by `git checkout <upstream runner ref> -- agent-runner` (the ref named in the owner's brief), with no merge. It is a separate first commit inside PR B, and the PR description says why. Its upstream `npm run typecheck && npm test` pass before any adaptation | P1, H5 |
| DC-4 | The plan comes from implementation-planner and runs through `/run-plan` in its own Claude Code session in `../devdigest-ci` | P5, P6 |
| DC-5 | ≤ 5 implementers; implementers write no tests in this workflow; fix loop ≤ 2 rounds or subagents; then architecture-reviewer, then plan-verifier | P5 |
| DC-6 | The boundary check (`comm -12 …`) lists only files in the shared table | P7, O1 |
| DC-7 | Own DB `devdigest_ci`, ports 3201/3200, own clone dir; never `devdigest` or 3000/3001 | P8 |
| DC-8 | Typecheck, module tests and the relevant evals all pass in the worktree, and failures are fixed before the merge | P9 |
| DC-9 | Merge order: A first, B updated, expected conflicts only, migration regenerated, B checks repeated | P10, H2 |
| DC-10 | After each merge: the full product check of both features on main, plus a separate nav check (Memory, Multi-Agent Review, Agent Performance, CI Runs, each with its active state) | P10, O5 |
| DC-11 | `workflow-retro` adds one row to `docs/retros/ledger.md`, on main after both merges. It holds measured tokens, the cost of both agents, wall-clock from start to green merge, the overlap period, the number of conflicts, human review time and re-runs. The H3 summary uses the same numbers | P11, O6, H3 |
| DC-12 | **Live check on the new public demo repository** `devdigest-ci-demo` in the owner's account, with GitHub Actions as the target (decisions Q1, Q23). Not a fork. Import it into `devdigest_ci`. Export the agent, which opens the PR from `devdigest/ci` with the manifest, skills, memory, runner and workflow (evidence: one commit, base untouched). Review the PR by hand for permissions, triggers, secrets and how PR code is executed. Add the `OPENROUTER_API_KEY` secret. Merge. Mark "DevDigest Review" as a required check. Open a test PR in the same repository with a planted CRITICAL issue (no realistic secret literals: push protection blocks them). The agent's review appears on the PR. With "Fail CI on: Critical", the required check is red and merge is blocked. Grep the job log and the artifact for the key prefix: 0 hits. Refresh CI Runs: the run appears, linked to repo, PR and head SHA, with the Actions link and trace. Screenshot each step | B13, O3, O4 |
| DC-13 | No training-programme vocabulary and no milestone code (the owner's word list) in names, commits, PR, spec, plan or code | P13 |
| DC-14 | Everything is verified locally first. Each branch is pushed once, then the PR is opened | P14 |

## Decisions

Answers from the product owner (2026-12-20, relayed by the main session). They replace the former open questions, and
their numbers are kept for the references above.

- **Q1** CircleCI (`.circleci/config.yml`), Jenkins (`Jenkinsfile`) and Generic CLI (`.devdigest/run-review.sh --pr
  <number>`) are real, selectable targets whose files run the same bundled runner (CI-AC2, CI-AC37, CI-AC38). The live
  run and CI Runs ingest are verified for GitHub Actions only; the other targets are verified by their generated files.
  Two follow-ups were derived by spec-creator from Q1 and Q2 (the owner may override them):
  - **Q1-a** Base-commit config isolation (CI-AC11) is guaranteed for GitHub Actions only. The other targets run the
    checked-out `.devdigest/` and say so in the generated file's header comment.
  - **Q1-b** One installation per repository: one agent and one target.
- **Q2** One agent per target repository; a second export is blocked with a message naming the installed agent.
- **Q3** The extra shared rows are in the shared table of both specs: `trace.ts` shared by field, `review-api.ts`,
  the reviewer-core memory section, INSIGHTS files, the trace drawer, the GitHub port, the `agents.json` keys and the
  `CLAUDE.md` row.
- **Q4** `memory.jsonl` holds the `repo` entries of the target repository plus the `global` entries; `team` is excluded
  and there is no agent filter.
- **Q5** The accept rate uses only findings triaged in the studio, with its denominator. CI runs add to runs, findings,
  cost and duration.
- **Q6** CI runs are not linked to the studio's PR record and do not appear on the PR page.
- **Q7** Runner failures fail closed: non-zero exit, artifact `failed`, nothing posted.
- **Q8** No token-permission probe; errors and the setup docs name the permissions needed.
- **Q9** agent-runner installs with `pnpm install --frozen-lockfile`; checks run as `npm run typecheck && npm test`.
- **Q10** The runner selects memory by scope repo or global, then by overlap with the changed paths and identifiers,
  then confidence, then recency; at most 10 entries and 2,000 tokens.
- **Q11** One CI run per workflow run id; the first ingested attempt wins.
- **Q12** Only completed runs are ingested; in-progress and cancelled runs are not shown.
- **Q13** Auto-refresh runs every 60 s while CI Runs is visible. "auto-refresh on" is an indicator. Opening a CI tab
  refreshes once.
- **Q14** Periods:
  - CI Runs: 7 (default) / 30 / 90 days.
  - Agent Performance: 7 / 30 (default) / 90 days.
  - Stats tab: fixed at 30 days.
- **Q15** All three trigger chips can be toggled, and at least one is required.
- **Q16** Changing Configure regenerates the CI file and a notice says manual edits were replaced.
- **Q17** "GitHub Action setup docs →" opens the setup section of the agent-runner README.
- **Q18** Agents get a Cpu icon tile in a stable colour derived from the agent id.
- **Q19** `ci_fail_on = any` shows no segment selected, with the note "Currently: any severity (set in Config)".
- **Q20** A zip install records an installation with status "Manual".
- **Q21** With no open PR, `devdigest/ci` is reset to the default-branch head and a new PR is opened.
- **Q22** A task is a (repository, PR) pair; a caveat only, no "shared PRs only" toggle.
- **Q23** The demo repository is public, `devdigest-ci-demo`, in the owner's account.
- **Q24** Run history and CI-tab history show the 20 newest runs, without pagination.
- **Q25** A lower cost is green and a higher cost red on both screens.

Follow-ups from the review of 2026-12-26:

- **Q26** An export always writes `provider: openrouter`, because the runner calls OpenRouter only and the target
  repository holds only `OPENROUTER_API_KEY`. The model becomes an OpenRouter id: OpenRouter ids and ids that already
  have a vendor prefix are kept, OpenAI ids get `openai/`, and Anthropic ids get `anthropic/` without the date or
  `-latest` suffix and with dots between version digits (`claude-sonnet-4-5-20250929` → `anthropic/claude-sonnet-4.5`).
  A model OpenRouter does not serve fails the CI run with `llm_error`, like any other model error (CI-AC39).
- **Q27** agent-runner ships in its own pull request (#19), merged before this one, so this feature's diff holds only the
  studio side. That pull request also adds the runner's CI job (`.github/workflows/agent-runner.yml`: typecheck,
  tests, bundle build).

## Traceability

Filled after implementation from the plan-verifier's final matrix. Until then the live copy is the AC coverage table in
`docs/plans/export-to-ci.md`.

From the final plan-verifier matrix (`docs/plans/export-to-ci.verify.md`, 2026-12-21). Short paths: `S/` = `server/src/`, `T/` = `server/test/`, `C/` = `client/src/`, `R/` = `agent-runner/src/`, `Tab/` = `client/src/app/agents/[id]/_components/AgentEditor/_components/`. All 39 ACs closed; the live rows were confirmed on the demo repository. CI-AC39 was added and closed after the review of 2026-12-26.

| AC-ID | Plan task | Test / check | Commit | Status |
|---|---|---|---|---|
| CI-AC1 | T3 | `ExportWizard.test.tsx:153`; `CiTab.test.tsx:333,354` | 0430515 | closed |
| CI-AC2 | T3 | `ExportWizard.test.tsx:166-173` (cards and labels); outline shown in code only | 0430515 | closed |
| CI-AC3 | T2, T3 | `T/ci-export-service.test.ts:194`; `T/ci-routes.it.test.ts:178`; `ExportWizard.test.tsx:184-227` | 772bcad, 0430515 | closed |
| CI-AC4 | T2, T3 | `T/ci-domain.test.ts:179`; `ExportWizard.test.tsx:230-258`, `:307` (Q15, Q16) | 772bcad, 0430515 | closed |
| CI-AC5 | T1–T3 | `T/ci-export-service.test.ts:344,379`; `T/ci-octokit.test.ts:60,69,79`; `T/ci-routes.it.test.ts:200`; `ExportWizard.test.tsx:279-304` | 0776071, 5e8c201, 772bcad, 0430515 | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21) |
| CI-AC6 | T2, T3 | `T/ci-export-service.test.ts:544,563`; `T/ci-routes.it.test.ts:200` (zip part); `ExportWizard.test.tsx:403-416` | 0776071, 0430515 | closed |
| CI-AC7 | T2, T3 | `T/ci-export-service.test.ts:454-540`; `T/ci-domain.test.ts:894-916`; `T/ci-routes.it.test.ts:222`; `ExportWizard.test.tsx:375` | 0776071, 772bcad, 0430515 | closed |
| CI-AC8 | T1, T2, T5 | `T/ci-domain.test.ts:549` (runs `git grep`), `:568`; `R/manifest.test.ts:78`; `R/run.test.ts:713-717` | 593617f, 6b25a9a | closed |
| CI-AC9 | T2 | `T/ci-domain.test.ts:167,222` | 9c6ecf8, 772bcad | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21) |
| CI-AC10 | T2 | `T/ci-domain.test.ts:193` | 9c6ecf8 | closed · whether the 3 SHAs exist on GitHub can only be confirmed in DC-12 |
| CI-AC11 | T2, T5 | `T/ci-domain.test.ts:222` | 9c6ecf8 | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21) |
| CI-AC12 | T5 | `R/run.test.ts:404,415,546` | 6b25a9a, 5b9d563 | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21). The job name "DevDigest Review" (`ci-files.ts:57`) is not asserted |
| CI-AC13 | T5 | `R/run.test.ts:274,289,301,546`, `:356` (payload parity, inline comments included) | a0168c0, 6b25a9a | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21) |
| CI-AC14 | T5 | `R/run.test.ts:563,610`; `R/memory.test.ts:120,170,196,328` | 6b25a9a, 772bcad | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21) |
| CI-AC15 | T2 | `T/ci-domain.test.ts:647-704`; `T/ci-store.it.test.ts:167`; `T/ci-export-service.test.ts:229,297,312`; `server/test/ci-domain.test.ts` (all global entries written, newest first; 200-line / 256 KB caps), `server/test/ci-export-service.test.ts` (Preview and Install publish repo + all global entries, no visibility call), `server/test/ci-store.it.test.ts` (team and archived excluded) | 9c6ecf8, 772bcad, b949974 | closed |
| CI-AC16 | T1, T2, T5 | `R/artifact.test.ts:74,94`; `R/run.test.ts:313,632,644,660`. **No test covers the upload step**; `server/test/ci-domain.test.ts:236-247` (Upload artifact step `if: always() && …`, name `devdigest-result`, path `devdigest-result.json`, job "DevDigest Review"); live: Actions run 50685948059 uploaded the artifact on a failed job and it was ingested | a0168c0, 6b25a9a, 9c6ecf8, b949974 | closed |
| CI-AC17 | T1, T2 | `T/ci-domain.test.ts:737` (`it.each`, 26 cases); `T/ci-refresh-service.test.ts:211` (logs `reason: 'sha_mismatch'`); `T/ci-octokit.test.ts:103`; `T/ci-routes.it.test.ts:258` | 9c6ecf8, 0776071 | closed |
| CI-AC18 | T1, T2 | `T/ci-store.it.test.ts:306,356` (concurrent); `T/ci-domain.test.ts:776,795,821`; `T/ci-refresh-service.test.ts:188,336`; `T/ci-routes.it.test.ts:258` | 0776071, 5e8c201, 772bcad | closed |
| CI-AC19 | T2, T3 | `T/ci-refresh-service.test.ts:222-317`; `CiRunsView.test.tsx:110,307`; `CiTab.test.tsx:276-277` | 0776071, 0430515 | closed |
| CI-AC20 | T2, T3 | `CiRunsTable.test.tsx:38,105`; `CiRunsView.test.tsx:110,138`; `T/ci-store.it.test.ts:388,411`; `T/ci-routes.it.test.ts:258` | 0430515, 5e8c201, 772bcad | closed · spec's "UI check after DC-12" still open |
| CI-AC21 | T2, T3 | `CiRunsView.test.tsx:208`; `T/ci-store.it.test.ts:425,435`; `T/ci-routes.it.test.ts:154,258` | 0776071, 0430515 | closed |
| CI-AC22 | T2, T3 | `CiTab.test.tsx:225`; `T/ci-store.it.test.ts:266,376`; `T/ci-routes.it.test.ts:246` | 0776071, 0430515 | closed |
| CI-AC23 | T2, T3 | `CiTab.test.tsx:303,323`; `T/ci-export-service.test.ts:235` | 0430515 | closed |
| CI-AC24 | T1–T3 | `CiTab.test.tsx:303,354`; `T/ci-store.it.test.ts:266`; `T/ci-export-service.test.ts:396,410`; `T/ci-octokit.test.ts:60,69` | 0430515, 772bcad | closed · live: Actions run 50685948059 on PolishchukViacheslav/devdigest-ci-demo PR #2 (2026-12-21) |
| CI-AC25 | T3 | `CiTab.test.tsx:333`; `CiRunsView.test.tsx:252,269`; `ci-runs/…/helpers.test.ts:40` | 0430515 | closed |
| CI-AC26 | T4 | `T/agent-stats.it.test.ts:182` (matches SQL counts), `:218`; `T/agent-stats-domain.test.ts:44,157`; `T/agent-stats-service.test.ts:119,136,156`; `AcceptRate.test.tsx:7,32`; StatsTab `:192,293`; AgentPerformanceView `:169,194,200`; AgentCard `:121` | 0a8bc2c, 964bbae | closed |
| CI-AC27 | T4 | `StatsTab.test.tsx:167,282`; `T/agent-stats-service.test.ts:163`; `T/agent-stats.it.test.ts:256` | 0a8bc2c, 964bbae | closed |
| CI-AC28 | T4 | `StatsTab.test.tsx:194-210`; `T/agent-stats-service.test.ts:194,215`; `T/agent-stats.it.test.ts:279,305`; `T/agent-stats-domain.test.ts:98,125,239` | 0a8bc2c, 964bbae | closed |
| CI-AC29 | T4 | `StatsTab.test.tsx:212-239,242`; `T/agent-stats-service.test.ts:242`; `T/agent-stats.it.test.ts:226,326` | 964bbae, 772bcad | closed |
| CI-AC30 | T4 | `AgentPerformanceView.test.tsx:141,221,258`; `T/agent-stats-service.test.ts:394`; `C/lib/agentStats.test.ts:44` (stable colour) | 0a8bc2c, 964bbae | closed |
| CI-AC31 | T4 | `AgentPerformanceView.test.tsx:221` | 964bbae | closed |
| CI-AC32 | T4 | `AgentPerformanceView.test.tsx:208-218`; `T/agent-stats.it.test.ts:348,368`; `T/agent-stats-service.test.ts:364`; `T/agent-stats-domain.test.ts:188` | 0a8bc2c, 964bbae | closed |
| CI-AC33 | T4 | `T/agent-stats-domain.test.ts:62-96`; `T/agent-stats-service.test.ts:308,327`; `T/agent-stats.it.test.ts:390,402`; `AgentPerformanceView.test.tsx:176-181,258` | 0a8bc2c, 964bbae | closed |
| CI-AC34 | T1 | `C/vendor/ui/nav.test.ts:33-67` (entries only; active state not tested) | 593617f | closed (shown in code) |
| CI-AC35 | T4 | `AgentCard.test.tsx:87` | 964bbae | closed |
| CI-AC36 | T1, T2, M4 | `TraceBody.test.tsx:151,170`; `CiRunsView.test.tsx:138`; `StatsTab.test.tsx:242`; `CiTab.test.tsx:280`; `T/ci-domain.test.ts:795` | 772bcad | closed · real-run check after DC-12 |
| CI-AC37 | T2, T3 | `T/ci-domain.test.ts:535`; `ExportWizard.test.tsx:348` (CircleCI only in the UI test) | 9c6ecf8, 0430515 | closed |
| CI-AC38 | T2 | `T/ci-domain.test.ts:285-531` (runs the generated shell for real) | 0776071, 772bcad | closed (`circleci config validate` not run; it is optional) |
| CI-AC39 | review follow-up (Q26) | `T/ci-domain.test.ts` manifest: "always names OpenRouter and an OpenRouter model id…", "maps model ids to OpenRouter ids…"; `T/ci-export-service.test.ts` "previews an Anthropic agent with provider openrouter…" | this change (see `docs/plans/export-to-ci.verify.md`, review addendum) | closed |

## Self-check

- [x] Every AC has an ID, a priority and a verification hint
- [ ] Every AC is one EARS sentence with one trigger and one observable response. Most pass. CI-AC4, CI-AC22, CI-AC25,
  CI-AC30 and CI-AC38 list the contents or properties of one screen or file set as a single response, and CI-AC24 pairs
  a marker with its button. They were kept compound on purpose to stay within the AC budget. The planner may split them
  under new IDs.
- [x] Every input in a criterion has a row in Inputs & provenance
- [x] Every budget has an explicit unit
- [x] Every edge case maps to an AC or is marked "accepted" with a reason
- [x] Every design gap is resolved with an AC or a recorded decision
- [x] No implementation detail. Paths appear only as evidence, in the target-file contract and in the Ownership and
  Merge sections, which the brief requires. No function names or task steps.
- [x] Status is Approved: no clarification marker remains, and the owner's approval was relayed on 2026-12-20
- [x] Traceability table lists every AC-ID (CI-AC1 … CI-AC39)
