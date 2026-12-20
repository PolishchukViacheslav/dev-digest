# Spec: Multi-Agent Review and reviewer memory

<!-- Written by the spec-creator agent. WHAT and WHY only — no file-by-file steps, no function names.
     Owner decisions are recorded in the Decisions section and referenced as [DECn]. -->

| Field | Value |
|---|---|
| Status | Approved (2026-12-20, by the product owner) — all 19 proposed defaults accepted (see Decisions) |
| Owner | Product owner (decisions relayed by the main session) |
| Date | 2026-12-20 · updated 2026-12-20 |
| Packages | server · client · reviewer-core (memory prompt section only) · shared contracts (`@devdigest/shared`: server source + client manual copy). mcp-server is a consumer whose existing call must keep working (not changed). |
| Related | Sibling spec `specs/export-to-ci.md` (worktree B, stacked on this one). `specs/eval-pipeline.md` (Turn into eval case, reused as is). Plan to come: `docs/plans/multi-agent-review.md`. Reference implementation for ideas only: the upstream multi-agent reference branch, commit cf47df3 — it has no memory work. |
| AC prefix | MAR |

## Problem & goals

One pull request can carry security risks, performance problems and broken domain rules at the same time. DevDigest
already has specialised reviewer agents, but a reviewer can run only one agent or all enabled agents
(`client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx:53-84`), the agents
run one after another (`server/src/modules/reviews/run-executor.ts:141-172`), and their findings land in separate
review cards. Nobody can see that three agents flagged the same line, that one agent stayed silent where another raised
a warning, or what the fan-out cost.

The second problem is amnesia. Every run starts from zero: a finding the team dismissed yesterday comes back today.
A `memory` table, `Memory*` contracts and a memory slot in the prompt exist, but nothing writes or reads them
(`server/src/db/schema/knowledge.ts:8-29`, `reviewer-core/src/prompt.ts:155-156`, `run-executor.ts:351` writes
`memory_pulled: []`). "Learning" here means one thing only: the system stores the team's decision outside the model,
ties it to its source and scope, and adds the relevant entries to the next run's context. Model weights never change.

Goals (observable):
1. A reviewer picks any subset of agents for a PR, sees the expected time and cost before running, and the agents run
   in parallel, each in its own context; one agent failing never cancels the others.
2. A multi-agent run is one parent record with its agent runs; the Multi-Agent Review page reopens the latest one and
   lists recent ones, and the PR page links to it.
3. Findings of different agents about the same code are grouped (originals and authorship kept), and disagreements —
   including "did not flag" — are visible.
4. Every agent's work is explainable from the same trace drawer as on the PR page: live log, tokens, cost per call,
   grounding-gate decisions, memory pulled.
5. Learn stores a team decision with provenance and scope; the next run pulls only relevant entries; a finding the team
   dismissed and learned does not come back on the next run of that agent on that repository (measured).
6. A curator shows duplicate, stale and conflicting memory and changes it only through a dry run, with provenance and
   restore.

## Non-goals

- The Compose Review drawer (curating findings before publishing a review).
- Everything owned by the sibling spec `specs/export-to-ci.md`: the CI engine, the `agent-runner/` package, the CI Runs
  page, Per-Agent Stats and the Agent Performance page, the Agent Editor CI and Stats tabs, and the export of
  `.devdigest/memory.jsonl` to CI.
- Changing the grounding gate's rule or the prompt-injection approach of reviewer-core (`INJECTION_GUARD` +
  `wrapUntrusted`, no keyword denylist — `reviewer-core/CLAUDE.md` invariants).
- Any model call for grouping, estimates, memory retrieval, suppression or curation. No model-written memory content.
- Creating memory automatically from Accept or Dismiss.
- Fan-out of review runs through git worktrees, a durable or multi-instance event bus (the run bus stays in-memory,
  single API instance — `server/CLAUDE.md` Gotchas), or price-table cost prediction before a run.
- Memory shared across workspaces, roles or permissions (single workspace, no roles).
- A nightly curator job (the curator runs on demand, DEC15) and purging archived memory.
- GitHub reply threads or comment editing beyond posting one comment per Reply (DEC1).
- Layouts below 1280 px wide.
- Clicking a Columns mini-card to jump to that finding in the Tabs view. The design wires no handler (agreed with the
  spec approval).

## Users & flows

**Actors.** The reviewer in the DevDigest studio (single workspace, no roles). The `devdigest-mcp` client, which keeps
using the single-agent request form (`mcp-server/src/api/client.ts:124`).

**Flow A — pick agents on a PR.** PR header "Run Review" → "Pick agents to run" panel (every enabled agent, checked) →
the reviewer adjusts the set → "Run multi-agent review (N)" → one multi-agent run starts; the PR page shows the live
status as today plus a link to the multi-run view (MAR-AC5, MAR-AC6, MAR-AC20). The same picker sits in dashboard PR rows
and the Agent Editor header (MAR-AC7).

**Flow B — Configure run.** Sidebar GLOBAL "Multi-Agent Review" → the latest multi-run's results, or Configure run when
none exists (MAR-AC11) → "Start new review" → step 1 pick a PR, step 2 pick agents with per-agent estimates → pre-run
estimate "≈ 8.2s · $0.20 · parallel fan-out" → "Run multi-agent review (N)" → results (MAR-AC8–MAR-AC10).

**Flow C — read results.** Header and meta row; Columns view with live per-agent status and cost, mini finding cards
and "View trace"; Tabs view with full finding cards and actions; "Where agents disagree" with "Show only conflicts"
(MAR-AC12–MAR-AC18). "View trace" opens the PR page's drawer (MAR-AC14, MAR-AC21, MAR-AC22, MAR-AC28).

**Flow D — learn and remember.** On a finding the team accepted or dismissed → Learn → dialog (content, kind, scope,
confidence; wide scope needs confirmation) → memory entry with provenance (MAR-AC25, MAR-AC26) → the next run pulls
the relevant entries into its prompt, and a learned dismissal suppresses the same finding (MAR-AC27, MAR-AC29).

**Flow E — Memory screen and curator.** Sidebar GLOBAL "Memory" → filters, search, cards, detail pane with Edit and
Delete → "Run curator" → dry-run report → apply selected proposals → archived entries restorable (MAR-AC30–MAR-AC34).

**UI states.**

| Screen | Empty | Loading | Error | Degraded / partial | Stale |
|---|---|---|---|---|---|
| Picker | "Select an agent" (none checked); no enabled agents → only "Configure agents…" | skeleton rows | toast with the API error (incl. 429 rate limit) | agent without history shows "no history" | — |
| Configure run | "Pick a pull request first"; repo without reviewable PRs → "No pull requests to review" | skeleton | inline error, Run disabled | some agents without history → left out of the estimate | — |
| Results | no enabled agents → "No agents selected" (MAR-AC19) | skeleton columns | inline error with retry | failed / cancelled columns show their error; cost partial → "≥" (MAR-AC23) | a run left "running" after an API restart stays running (accepted, see Edge cases) |
| Trace drawer | run without memory → "Memory pulled: 0 items" | existing drawer states | existing | trace of a legacy run lacks the new sections → sections hidden | — |
| Memory | "No memory matches" (`client/messages/en/memory.json:9-11`) | skeleton cards | "Could not load memory." | search runs in keyword mode without an embedder key (MAR-AC31) | entries unused > 60 days hidden unless "Show stale (>60d)" |

```mermaid
sequenceDiagram
  participant UI as Studio (picker / Configure run)
  participant API as Review request (POST /pulls/:id/review)
  participant MR as Multi-agent run records
  participant EX as Run executor
  participant MEM as Memory
  participant RC as reviewer-core (per agent)
  participant BUS as Run event bus (SSE)
  UI->>API: agent set for PR
  API->>MR: parent + one agent run per agent
  API-->>UI: multi-run id + run ids (before any agent finishes)
  EX->>EX: load diff once, resolve intent once
  EX->>MEM: select relevant entries once
  par each agent concurrently
    EX->>RC: prompt (diff, intent, memory as untrusted data)
    RC-->>EX: review, grounding kept/dropped, usage per call
    EX->>EX: suppress learned dismissals, redact secrets in the stored trace
    EX->>MR: review, findings, trace, status
    EX-->>BUS: live events per run
  end
  BUS-->>UI: live status per column (replay on reconnect)
```

```mermaid
flowchart LR
  F["Finding accepted or dismissed"] -->|"Learn + confirm scope"| E[("Memory entry: content, kind, scope, provenance")]
  E -->|"next run: scope covers repo AND relates to diff, capped"| P["Prompt memory block (untrusted data)"]
  E -->|"learned dismissal matches a new finding"| S["Finding suppressed, listed in trace"]
  E --> C["Curator dry run: duplicates / stale / conflicts"]
  C -->|"user applies selected proposals"| A[("Archived originals with provenance")]
  A -->|"Restore"| E
```

## Design sources & gaps found

| Source | What it shows |
|---|---|
| Design export `Dev Digest/screen_multiagent.jsx` (artboards "configure run", "empty (no PR chosen yet)", "Columns (results)", "Tabs + detail (results)", "no agents") | Configure run (PR step, agent cards "8.2s · $0.06", Select all / Clear all, run bar and "≈ 8.2s · $0.20 · parallel fan-out"), results header and meta row, Columns, Tabs, "Where agents disagree" with "Show only conflicts" and "did not flag", empty states |
| Design export `components2.jsx` `RunReviewDropdown` | "Pick agents to run" panel (288 px), checkbox rows with "~6s", "Select all" / "Clear", "Select an agent" / "Run <name>" / "Run multi-agent review (N)", "Configure agents…"; mounted in the PR header, Agent Editor header and dashboard rows |
| Design export `prdetail_runs.jsx` | PR Detail Agent runs tab: timeline rows and Review Runs cards opening the trace drawer |
| Design export `screen_trace.jsx` | Trace drawer: Configuration incl. "Memory pulled: 2 items", Stats, Prompt assembly blocks, Tool calls, Raw output, "Copy raw output", "Stop run" (running only) |
| Design export `findings.jsx` | FindingCard actions Accept / Dismiss / Learn / Turn into eval case / Reply to author, Accepted / Dismissed badges |
| Design export `screen_memory.jsx`, `chrome.jsx` | Memory screen (Scope / Kind / Freshness filters with counts, search with "semantic" badge, cards, detail pane with Edit / Delete, CONFIDENCE / SCOPE / UPDATED, Source contexts); sidebar GLOBAL items "Memory" and "Multi-Agent Review" |
| Code `server/src/modules/reviews/routes.ts:27-46`, `service.ts:47-58,104-140` | Review request accepts `{agentId}` or `{all}` only; runs created up front, executed fire-and-forget |
| Code `server/src/modules/reviews/run-executor.ts:106,122,141-172` | Diff and intent prepared once per call; agents awaited one by one; per-agent failure isolated |
| Code `server/src/db/schema/runs.ts:43-52`, `knowledge.ts:8-29` | `multi_agent_runs` (id, workspace, PR, ran_at) and `memory` exist; nothing reads or writes them; `agent_runs` has no link to a multi-run |
| Code `server/src/vendor/shared/contracts/observability.ts:23-85,126-139`, `knowledge.ts:109-134`, `trace.ts:72-104` | `AgentColumn`, `Conflict`, `ConflictTake`, `MultiAgentRun`, `CuratorResult`, `Memory*`, `MemoryPulled` exist unused |
| Code `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/RunTraceDrawer.tsx:20-30,84-92` | Drawer takes a run id and loads its own data; "Copy raw output" works; no "Stop run"; memory shown as a count only |
| Code `reviewer-core/src/review/run.ts:124,189,256,271-273` | Cost = sum of all model calls of a run, null if any call is unpriced; grounding-dropped findings exist in the outcome but reach only log lines |
| Code `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:116-142` | Accept, Dismiss, Turn into eval case rendered; Learn and Reply to author not rendered although `FindingActionKind` has `learn` and `reply` (`server/src/vendor/shared/contracts/findings.ts:82`) |

Gaps the design does not cover:
- Live run states (running, failed, cancelled) in column headers and tabs are not drawn → resolved by MAR-AC13, MAR-AC12.
- "View trace" (columns, tabs), "Learn", "Configure agents…", "Configure run" CTA in the no-agents state and "Copy raw
  output" / "Stop run" have no handler in the mock → resolved by MAR-AC14, MAR-AC25, MAR-AC5, MAR-AC19, MAR-AC21.
- No Learn dialog is designed (content, kind, scope, confirmation) → resolved by DEC5, MAR-AC25, MAR-AC26.
- "Reply to author" behaviour is not designed → resolved by DEC1, MAR-AC35.
- "Start new review" and a recent-runs list are not drawn, yet the page must reopen the latest run → resolved by DEC12,
  MAR-AC11.
- The meta row says "fan-out via worktrees" and "{max}s total"; reviews do not use worktrees, and the honest total is
  measured wall-clock → resolved by DEC8, MAR-AC12.
- Real agents have no colour, icon or persona summary (the mock's `PERSONAS` set) → resolved by DEC9; card text = the
  agent's description in Configure run and the review summary in results (MAR-AC8, MAR-AC15).
- No "no history" estimate state and no partial-cost state are drawn → resolved by MAR-AC9, MAR-AC23 (DEC6, DEC7).
- An agent that failed would wrongly read "did not flag" in the disagreement grid → resolved by MAR-AC17 ("no result").
- The design's PR dropdown hides only stale PRs → resolved by DEC10 (also hide closed and merged), MAR-AC8.
- The trace drawer design has no place for grounding-dropped findings, per-call cost or suppressed findings → resolved by
  MAR-AC22, MAR-AC29 using the drawer's existing section styles.
- The Memory design has no curator controls, no archive or restore, and claims "pgvector · curated nightly" → resolved
  by DEC2, DEC15, MAR-AC31, MAR-AC33, MAR-AC34.
- The picker in the Agent Editor header has no PR to run on → resolved by DEC11, MAR-AC7.
- "Turn into eval case" in the design shows on every finding; the product shows it on accepted or dismissed findings
  only (`specs/eval-pipeline.md` EP-AC1) → kept as shipped, no change.
- Dashboard rows give no feedback after a run starts → resolved by MAR-AC7 (toast with link).
- Accessibility (keyboard picker, status announcements) is not specified → resolved in Non-functional.

## Inputs & provenance

| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| Agent set for a run | Reviewer (picker / Configure run) | request time | trusted ids, validated against the workspace's agents | request rejected, nothing created (MAR-AC1) |
| Agent config (prompt, model, skills, enabled, description) | Agents in Postgres | request time (snapshot per run) | trusted | agent deleted later → run keeps its stored name |
| Pull request (number, title, status, files, head) | GitHub sync into Postgres | before the run (the PR page sync) | title/body untrusted text | empty diff → every agent run fails with an explicit error (Edge cases) |
| Diff | git clone or synced PR files (`diff-loader.ts:8-29`) | once per multi-run | untrusted | all agent runs fail with the load error (existing behaviour) |
| Intent | intent module | once per multi-run | untrusted (derived from PR text) | run proceeds without intent (existing, `run-executor.ts:137-139`) |
| Past runs (duration, cost, status per agent) | `agent_runs` written by the run executor | read at estimate time | trusted | "no history" (MAR-AC9) |
| Run cost and tokens | provider usage (`usage.cost`) or price book, summed per run by reviewer-core | run end | trusted | `null` = unknown, shown "—" / "≥" (MAR-AC23) |
| Findings, summary, score | the agent's model output after the grounding gate | run end | untrusted (model output) | failed run → no findings, "no result" take (MAR-AC17) |
| Grounding decisions (kept / dropped with reason) | reviewer-core grounding gate | run end | trusted | legacy trace → section hidden |
| Live run events | in-memory run bus with replay | during the run | trusted | lost on API restart (accepted, Edge cases) |
| Team decision on a finding (accepted / dismissed) | Reviewer via Accept / Dismiss | before Learn | trusted | Learn disabled (MAR-AC25, DEC5) |
| Memory entry content | Reviewer in the Learn dialog or Edit, prefilled from model-written finding text | Learn / Edit time | untrusted when it enters a prompt | nothing pulled |
| Scope confirmation | Reviewer | Learn / Edit time | trusted | entry not saved with a wide scope (MAR-AC26) |
| Memory relevance signals (changed paths, hunk text) | the run's diff | run start | untrusted, used only for matching | no entry matches → empty memory block |
| Query embedding (semantic search only) | embedder port (`server/src/vendor/shared/adapters.ts:90-94`, OpenAI) | search time | trusted service output | keyword mode (MAR-AC31, DEC2) |
| Curator report | computed from active memory entries | on demand | trusted | "Nothing to curate" |
| GitHub token (Reply to author) | secrets provider | reply time | secret, never logged | inline "Connect a GitHub token…" error (MAR-AC35) |

## Contracts (shape level)

All shapes live in `@devdigest/shared` (`server/src/vendor/shared`). Every change is mirrored into
`client/src/vendor/shared` in the same commit, and server, client and reviewer-core are typechecked. New fields on
persisted documents are optional so stored traces keep parsing.

**Changed — `RunRequest`** (platform.ts, owner A): `{ agentId?: string, all?: boolean, agentIds?: string[] (1–10 distinct
ids) }`; exactly one form per request. Only `agentIds` creates a multi-agent run; the two legacy forms behave as today.

**Changed — `ReviewRunResponse`** (review-api.ts, owner A, DEC4): `{ pr_id, runs: ReviewRunTarget[], reviews: [],
multi_run_id: string | null }` — null for the legacy forms.

**Changed — `RunSummary`** (trace.ts, owner A for this field, DEC4): `+ multi_run_id: string | null`.

**Changed — `RunTrace`** (trace.ts, owner A for these fields, DEC4):
- `memory_pulled[]`: `{ id: string, scope: MemoryScope, kind: MemoryKind, pr?: int | null, text: string }` (adds id,
  scope, kind to the existing `{pr?, text}`).
- `+ prompt_tokens?: Record<block, int ≥ 0>` — estimated tokens per prompt block (system, skills, memory, specs,
  repo map, callers, PR description, diff).
- `+ calls?: { label: string, tokens_in: int, tokens_out: int, cost_usd: number | null, ms: int }[]` — one per model call.
- `+ grounding_dropped?: { title: string, file: string, start_line: int, end_line: int, reason: string }[]`.
- `+ suppressed?: { title: string, file: string, start_line: int, memory_id: string }[]`.
- Stored prompt blocks, `raw_output` and `log[].msg` are redacted (MAR-AC24).

**Changed — `AgentColumn`** (observability.ts, owner A): `status: 'running' | 'done' | 'failed' | 'cancelled'`,
`+ error: string | null`, `+ tokens_in: int | null`, `+ tokens_out: int | null`.

**Changed — `ConflictTake`**: `{ agent_id, persona (agent name), verdict: Severity | 'ignored' (did not flag) |
'no_result' (failed or cancelled), note: string, finding_ids: string[] }`.

**Changed — `Conflict`** (a finding group): `{ file, line: int, end_line: int, title, takes: ConflictTake[],
divergent: boolean }` — `divergent` is false only when every finished agent flagged with the same severity.

**Changed — `MultiAgentRun`**: `{ id, pr_id, pr_number, + pr_title, + repo_id, + repo_full_name, ran_at, + status:
'running' | 'done' | 'partial' | 'failed', agent_count, total_duration_ms (wall-clock from start to the last agent's
end, or elapsed while running), total_cost_usd: number | null (sum of known child costs), + cost_complete: boolean,
columns: AgentColumn[], conflicts: Conflict[] }`.

**New — `MultiAgentRunSummary`**: `{ id, pr_id, pr_number, pr_title, repo_full_name, ran_at, agent_count, status }` —
the recent-runs list (max 10, newest first).

**New — `AgentEstimate`**: `{ agent_id, avg_duration_ms: int | null, avg_cost_usd: number | null, sample_runs: int 0–10 }`.

**Changed — `MemorySource`** (knowledge.ts, owner A): `{ pr: int | null, context: string }` plus optional provenance
`{ repo_id, finding_id, run_id, multi_run_id, agent_id, agent_name, decision: 'accepted' | 'dismissed' | null, file,
start_line, end_line, title, category }`.

**New — `MemoryEntry`**: `MemoryItem` (`content, scope, kind, confidence 0–1, sources[]`) plus `{ id, repo_id: string |
null, repo_full_name: string | null, state: 'active' | 'archived', created_at, updated_at, last_used_at: string | null,
history: MemoryEvent[] }`.

**New — `MemoryEvent`**: `{ action: 'created' | 'edited' | 'archived' | 'merged' | 'restored', at, by, reason: string |
null, related_ids: string[] }`.

**New — `LearnRequest`**: `{ content: string 1–2000 chars, kind: MemoryKind, scope: MemoryScope, confidence: 0–1,
confirm_wide_scope: boolean }` (must be true when scope ≠ repo); response `{ memory_id, created: boolean }` (created is
false when the finding already had an entry). It is the body of the existing `learn` finding action
(`FindingActionKind`, findings.ts:82).

**New — `MemoryUpdate`**: partial of `LearnRequest`, same wide-scope rule.

**New — `MemoryList`**: request `{ scope[], kind[], include_stale, include_archived, q? }`; response `{ entries:
MemoryEntry[], counts: { scope: Record<MemoryScope,int>, kind: Record<MemoryKind,int> }, search_mode: 'semantic' |
'keyword', last_curated_at: string | null }`.

**Changed — `CuratorResult`** (observability.ts, owner A): `{ dry_run: boolean, scanned: int, proposals:
CuratorProposal[], merges: CuratorMerge[], removed: int }`; **new `CuratorProposal`** `{ id, reason: 'duplicate' |
'stale' | 'conflict', action: 'merge' | 'archive', entry_ids: string[], merged_content?: string, similarity?: number,
sources: MemorySource[] }`; apply request `{ proposal_ids: string[], archive_ids?: string[] (for conflicts: which
side to archive), based_on_report_at }`.

**Attribution guarantee (read by the export-to-ci spec).** Every finding stored by an agent run stays attributable to
exactly one agent run and agent (`reviews.run_id`, `reviews.agent_id`), and through the run to its multi-agent run when
there is one. Grouping, Accept, Dismiss and Learn never change it (MAR-AC16).

**Failure contract per hop.** Review request: 400 `invalid_run_request` for a bad agent set, 429 on the existing rate
limit, nothing created on error. Executor: diff failure fails every agent run of the call; an agent failure fails that
agent run only (MAR-AC3). Memory selection failure: the run continues with no memory and a log line (Edge cases).
Learn / Edit: 422 when a wide scope lacks confirmation. Curator apply: 409 when an entry changed after the dry run.
Reply: GitHub error passed through as an inline message.

## Acceptance criteria

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| MAR-AC1 | P1 | WHEN a client sends `POST /pulls/:id/review` naming a set of agents, the system SHALL record one multi-agent run for that PR and one agent run per named agent linked to it, and SHALL return the multi-run id and every agent run id before any agent finishes. | integration test (rows linked to one parent; response returns while a fake reviewer is still blocked) |
| MAR-AC2 | P1 | WHEN a multi-agent run executes, the system SHALL load the PR diff and resolve the intent once for the whole run and start every agent's review concurrently, each with its own prompt, model calls and stored review. | unit test (fake reviewer: one diff load, every start before the first finish) · log line (one "diff loaded" per multi-run) |
| MAR-AC3 | P1 | IF an agent of a multi-agent run fails, times out or is stopped, THEN the system SHALL record that agent run's status and error and SHALL let every other agent of the run finish and store its findings. | unit test (one fake agent throws; the others' reviews stored, statuses done/failed) |
| MAR-AC4 | P2 | WHEN a client sends the existing single-agent (`agentId`) or all-enabled (`all`) request form, the system SHALL accept it and return the existing response fields without creating a multi-agent run. | integration test · command (`cd mcp-server && pnpm test`) |
| MAR-AC5 | P2 | WHEN the reviewer opens "Run Review" in the PR header, the system SHALL show the "Pick agents to run" panel instead of the one-or-all menu: one checkbox row per enabled agent (all checked by default) with its "~Ns" estimate, a "Select all" / "Clear" link, a run button reading "Select an agent" (disabled), "Run <agent name>" or "Run multi-agent review (N)" by selection, and a "Configure agents…" link to the Agents page. | component test · UI check (design `RunReviewDropdown`) |
| MAR-AC6 | P1 | WHEN the reviewer confirms the picker on a PR, the system SHALL start one multi-agent run of exactly the checked agents on that PR and show their live status on the PR page with a link to that run's multi-agent view. | component test (request carries exactly the checked ids) · UI check (live run) |
| MAR-AC7 | P2 | WHERE the picker is shown in a dashboard PR row or in the Agent Editor header, the system SHALL offer the same agent list and SHALL, from a row, start the run on that row's PR with a toast linking to the multi-agent view, and, from the Agent Editor, open Configure run with the checked agents preselected and no PR chosen [DEC11]. | UI check (both places) |
| MAR-AC8 | P1 | WHILE Configure run is shown, the system SHALL show step 1 "Pull request" (dropdown of the active repository's reviewable PRs as "#N · title") and step 2 "Agents to run" (one selectable card per enabled agent with name, description and its estimate, plus "Select all" / "Clear all"), greying step 2 with "Pick a pull request first" until a PR is chosen, and a run button labelled "Run multi-agent review (N)", "Run 1 agent" or "Select agents" that is disabled without a PR or an agent [DEC10]. | component test · UI check (design artboards "configure run" and "empty") |
| MAR-AC9 | P1 | WHILE a PR and at least one agent are selected on Configure run, the system SHALL show "≈ {time}s · ${cost} · parallel fan-out", where each agent's figures are the mean duration and the mean recorded `cost_usd` of its last 10 completed runs (runs of unknown cost left out of the cost mean), time is the maximum and cost the sum over the selected agents with history, an agent without a completed run shows "no history" and is left out, and the line reads "No time/cost history yet · parallel fan-out" when no selected agent has history [DEC6]. | unit test (fixture runs: mean, last 10, null costs, max / sum, no history) · UI check |
| MAR-AC10 | P2 | WHEN the reviewer activates the run button on Configure run, the system SHALL start one multi-agent run of the selected agents on the chosen PR through the same review request as the picker and show that run's results. | component test · UI check |
| MAR-AC11 | P1 | WHEN the reviewer opens Multi-Agent Review from the sidebar's GLOBAL item "Multi-Agent Review" (shown active) and the workspace has at least one multi-agent run, the system SHALL show the most recent run's results, a list of the 10 most recent multi-agent runs to switch to, and a "Start new review" button that opens an empty Configure run [DEC12]. | component test · UI check |
| MAR-AC12 | P2 | WHEN a multi-agent run's results are shown, the system SHALL render the design's header (breadcrumb "Multi-Agent Review › #N", "Configure run" with tooltip "Change PR or agents" opening Configure run prefilled with this run's PR and agents, "{n} selected agents · parallel", a Columns / Tabs toggle whose choice survives reload, meta row "#N title · {n} agents · parallel fan-out · {s}s total · ${cost}") and, in Columns view, one column per agent with its colour, name, "{s}s · ${c}", score ring, finding mini-cards (severity, title, file:line) and a footer with "View trace" and "{n} findings" [DEC8, DEC9]. | UI check (side by side with design "Columns (results)") |
| MAR-AC13 | P1 | WHILE any agent of the shown multi-agent run is running, the system SHALL show each agent's status (running, done, failed, cancelled) in its column header and tab and update status, duration, cost and findings within 2 s of the change without a page reload. | integration test (status read reflects a finished fake agent) · UI check (live run, statuses change independently) |
| MAR-AC14 | P1 | WHEN the reviewer activates "View trace" on a column or a tab, the system SHALL open the same run-trace drawer as the PR page for that agent run, with the live log while it runs and, once finished, Configuration, Stats, Prompt assembly, Raw output and a working "Copy raw output". | component test (drawer opened with that run id) · UI check |
| MAR-AC15 | P1 | WHEN the reviewer switches to the Tabs view, the system SHALL show one tab per agent with its score, a detail header with score ring, review summary, "View trace" and "{s}s · ${c}", and that agent's findings as full finding cards with confidence, suggested fix and the actions Accept, Dismiss, Learn, Turn into eval case and Reply to author acting on the same finding records as the PR page. | component test · UI check (design "Tabs + detail") |
| MAR-AC16 | P1 | The system SHALL group the findings of a multi-agent run across agents when they are in the same file, their line ranges overlap and their substance is similar by a fixed deterministic rule with no model call [DEC13], and SHALL keep every original finding with its attribution to its agent run, agent and multi-agent run unchanged. | unit test (overlap / no overlap / different substance / transitive chain; same input → same groups; originals unchanged) |
| MAR-AC17 | P1 | WHEN results are shown, the system SHALL list under "Where agents disagree" each finding group with "file:line" and title and one take per agent of the run: for an agent that flagged, its highest severity in the group and its own finding title; for a finished agent that did not, "did not flag"; for a failed or cancelled agent, "no result". | unit test (takes per agent state) · UI check |
| MAR-AC18 | P2 | WHEN the reviewer turns "Show only conflicts" on (off by default), the system SHALL hide the groups in which every finished agent flagged with the same severity and keep the groups where the agents' takes differ. | component test |
| MAR-AC19 | P3 | IF the workspace has no enabled agent, THEN Multi-Agent Review SHALL show the "No agents selected" empty state with a "Configure run" call to action that opens the Agents page. | component test |
| MAR-AC20 | P2 | WHEN an agent run listed on the PR page's Agent runs tab belongs to a multi-agent run, the system SHALL show on its timeline row and its review run card a link that opens that multi-agent run's results view. | component test · UI check |
| MAR-AC21 | P2 | WHILE the run-trace drawer shows a running agent run, the system SHALL offer "Stop run", whose activation cancels only that agent run, shown as cancelled within 2 s while the other agents of its multi-agent run keep running. | integration test (cancel one of three fake agents) · UI check |
| MAR-AC22 | P1 | WHEN the run-trace drawer shows a finished run, the system SHALL show the estimated tokens of each prompt block, each model call with its tokens in→out, cost and duration, and the grounding-gate result as "{kept}/{total} passed" with every dropped finding and its reason. | unit test (trace from a fake outcome with 2 calls and 1 dropped finding) · UI check |
| MAR-AC23 | P2 | The system SHALL show each run's cost as its recorded cost, each multi-agent run's cost as the sum of its agent runs' recorded costs, "—" for an unknown run cost, and "≥ ${known sum}" with a tooltip naming the agents of unknown cost when only part of a multi-agent run's cost is known [DEC7]. | integration test (API totals equal stored sums) · UI check · Delivery check DC12 (provider dashboard) |
| MAR-AC24 | P1 | WHEN the system stores or streams a run trace, a live log line or a memory entry, it SHALL replace every detected secret (types in Non-functional) in prompt blocks, raw output, log text and memory content with "[REDACTED:<type>]", leaving the text sent to the model unchanged [DEC17]. | unit test (planted keys of each type absent from the stored trace, the event stream and memory) |
| MAR-AC25 | P1 | WHEN the reviewer confirms Learn on an accepted or dismissed finding, the system SHALL save one memory entry outside the model with the confirmed content, kind, scope (default "repo", bound to the PR's repository) and confidence and its provenance (finding, agent run, multi-agent run if any, PR number, repository, agent, the team's decision, author, time) [DEC5]. | integration test (entry and provenance stored; Accept or Dismiss without Learn stores none; a second Learn on the same finding returns the existing entry) · UI check |
| MAR-AC26 | P1 | IF the reviewer chooses scope "global" or "team" in Learn or Edit, THEN the system SHALL save the entry only after a separate explicit confirmation stating that it will apply to every repository of the workspace. | integration test (422 without confirmation) · component test |
| MAR-AC27 | P1 | WHEN an agent run starts, the system SHALL add to its prompt, as untrusted data, only the active memory entries whose scope covers the PR's repository and that relate to the diff (anchored to a changed file, or sharing significant terms with the changed paths or hunk text), at most 8 entries and 1,500 estimated tokens ranked by anchor match, confidence and recency, and SHALL record exactly those entries in the run's trace and as used at the run's start [DEC14, DEC16]. | unit test (other repo excluded, unrelated excluded, cap, order; prompt wraps them as untrusted; trace list equals the selection) |
| MAR-AC28 | P2 | WHEN the run-trace drawer shows a run that pulled memory, the system SHALL show "Memory pulled: N items" in Configuration and a "Memory" prompt block listing each pulled entry with its kind, scope and content. | component test · UI check |
| MAR-AC29 | P1 | IF a run produces a finding that matches a memory entry learned from a dismissed finding whose scope covers the PR's repository (same file, overlapping lines, similar substance as in MAR-AC16), THEN the system SHALL not store it as a finding and SHALL list it in the trace as suppressed with that memory entry's id [DEC3]. | unit test · Delivery check DC13 (measured re-run) |
| MAR-AC30 | P2 | WHEN the user opens Memory from the sidebar's GLOBAL item "Memory" (shown active), the system SHALL list the active entries as cards (kind pill, scope badge, confidence, content, source PR chips, last-used date) narrowed by the Scope and Kind checkboxes with live counts, hiding entries unused for more than 60 days unless "Show stale (>60d)" is on. | component test · UI check (design `screen_memory.jsx`) |
| MAR-AC31 | P2 | WHEN the user types a query in the Memory search, the system SHALL show only the entries that match it, best match first, and SHALL label the search "semantic" or "keyword" by the method actually used [DEC2]. | integration test · UI check |
| MAR-AC32 | P2 | WHEN the user selects a memory card, the system SHALL show the detail pane (kind, full content, CONFIDENCE, SCOPE, UPDATED, one "Source contexts" card per source with "PR #N" and its context, Edit, Delete), where a saved Edit updates content, kind, scope and confidence and appends an "edited" event to the entry's history. | component test · integration test |
| MAR-AC33 | P1 | WHEN the user runs the curator, the system SHALL produce a dry-run report of duplicate, stale and conflicting active entries, each with its proposed merge or archive and the provenance of every entry involved, without changing any entry [DEC15]. | unit test (fixtures per reason) · integration test (no row changed by the dry run) |
| MAR-AC34 | P1 | WHEN the user deletes a memory entry or applies selected curator proposals, the system SHALL archive exactly the affected entries (a merge also saves the merged entry with the union of their sources), record who, when, why and what replaced them, exclude them from retrieval, and offer Restore, which returns an archived entry unchanged to active. | integration test (archive, retrieval excludes it, restore round trip; 409 when an entry changed after the dry run) · UI check |
| MAR-AC35 | P2 | WHEN the reviewer sends "Reply to author" on a finding, the system SHALL post the typed text as a GitHub review comment on the finding's file and line of the PR and show GitHub's error inline if posting fails [DEC1]. | integration test (mock GitHub) · UI check |

Totals: 35 criteria — P1 20, P2 14, P3 1.

## Non-functional

| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency — run start | review request with an agent set returns in p95 ≤ 500 ms (no model call before responding) | integration test timing · log line |
| Latency — results and estimates | multi-run results read p95 ≤ 500 ms for ≤ 10 agents and ≤ 1,000 findings; estimates read p95 ≤ 300 ms; grouping ≤ 200 ms for 1,000 findings | integration test timing · unit test timing |
| Latency — live status | a status, cost or findings change visible in the UI ≤ 2 s after it is stored; on SSE loss the page falls back to polling every 4 s | UI check · component test |
| Parallel wall-clock | multi-run wall-clock ≤ slowest agent's duration + 5 s overhead (fake-reviewer test); real figures recorded in DC12 | unit test · Delivery check DC12 |
| Latency — memory | memory selection adds ≤ 200 ms to a multi-run start; Memory list and search p95 ≤ 500 ms for ≤ 2,000 entries; curator dry run ≤ 3 s for ≤ 2,000 entries | integration test timing |
| Volume | ≤ 10 agents per multi-run, all started at once, no queue [DEC18]; recent-runs list ≤ 10; memory prompt block ≤ 8 entries and ≤ 1,500 estimated tokens; memory content ≤ 2,000 chars; estimates from ≤ 10 runs per agent | unit test · integration test (400 above 10 agents) |
| LLM cost | no model call for grouping, estimates, retrieval, suppression, curator or keyword search; semantic search ≤ 1 embedding call per query; a multi-run costs the sum of its agent runs; memory adds ≤ 1,500 input tokens per agent run | unit test (fake LLM call counter = agents × calls) · trace |
| Security — untrusted data | diff, PR title and body, intent, finding text and memory content reach prompts only through `wrapUntrusted()`; `groundFindings()` stays mandatory and runs before suppression; memory and finding text render as plain text or safe Markdown (no raw HTML, `//` and `javascript:` links refused) | unit test (assembled prompt) · component test |
| Security — secrets | detected and redacted before storing or streaming: private-key blocks, AWS access keys, GitHub tokens, Slack tokens, npm tokens, Stripe secret keys, OpenAI / OpenRouter / Anthropic API keys, Google API keys, JWTs, database URLs with credentials, generic `secret|token|password|api_key` assignments of ≥ 8 chars; no API key or GitHub token in logs, traces, SSE events or API responses. Finding title, rationale and evidence are not redacted (accepted risk, DEC17). Pattern redaction of stored artifacts is not prompt-injection filtering; the reviewer-core "no denylist" decision stays | unit test (MAR-AC24) |
| Security — tenancy | every multi-run, estimate, memory and curator read or write is scoped to the caller's workspace; a repo-scoped entry is bound to its repository id; another workspace's ids answer 404 | integration test |
| Accessibility | picker and Configure run fully keyboard operable (Tab, Space toggles, Escape closes and returns focus to "Run Review"); every checkbox and toggle labelled; status changes announced through a polite live region; severity and status never conveyed by colour alone (icon + text) | component test · UI check |
| i18n | every new or changed user-facing string comes from `client/messages/en/*.json` (existing `runs.json` multi-agent strings, e.g. "fan-out via p-queue" and "Run all agents", are replaced by the design's labels); no braces or angle-bracket words in message text | command (`pnpm test` stderr has no `IntlError`) · UI check |
| Design fidelity | spacing, centring and components of Configure run, results, picker and Memory match the design; no control outside the design except those the owner accepted (Start new review, recent runs, Learn dialog, curator panel, archive view, PR-page link) | Delivery check DC14 (screenshots side by side) |

## Edge cases & failure modes

| Case | Expected behaviour | Covered by |
|---|---|---|
| Agent set has an unknown or other-workspace id, duplicates, 0 or more than 10 ids | 400 `invalid_run_request`; nothing created | MAR-AC1 |
| Same PR gets two multi-agent runs at once | two independent parents; the page shows the newest by start time | MAR-AC1, MAR-AC11 |
| Diff fails to load | every agent run of that multi-run fails with the load error; parent status `failed` | MAR-AC3 (existing behaviour) |
| PR never opened, so its files were never synced (server INSIGHTS 2026-11-30) | the PR's files are synced before the run starts, as the PR page does; if the diff is still empty, every agent run fails with "empty diff" instead of reporting approve | MAR-AC3 |
| One agent hits a provider error (e.g. 429) | that column `failed` with the error, cost unknown, take "no result"; the others finish | MAR-AC3, MAR-AC17, MAR-AC23 |
| "Stop run" on a single-call run | status `cancelled` within 2 s; the in-flight model call completes but its result is discarded (cancellation is checked between calls, `reviewer-core/src/review/run.ts:192-194`) | MAR-AC21 |
| API restarts mid-run | live events lost; runs stay `running` (no reaper for review runs today) | accepted: existing single-instance limitation (`server/CLAUDE.md` Gotchas) |
| SSE stream drops | status falls back to polling every 4 s | MAR-AC13 |
| Agent disabled or deleted after the run | the run keeps the stored agent name; disabled agents are not offered in new runs | MAR-AC5, MAR-AC8 |
| Agent's model changed since its history | estimate stays a mean of past runs, marked "≈" | accepted: estimate by definition (DEC6) |
| History contains runs of unknown cost | left out of the cost mean, kept in the time mean | MAR-AC9 |
| One agent has several findings in one group | its take shows the highest severity; all originals stay listed under the take | MAR-AC17 |
| 10 agents × 100 findings | columns ≥ 220 px wide, horizontal scroll beyond 5; grouping within budget | MAR-AC12, Non-functional |
| Learn on an untriaged finding | Learn disabled with the tooltip "Accept or dismiss first" | MAR-AC25 (DEC5) |
| Learn twice on the same finding | the existing entry is returned and shown, no duplicate | MAR-AC25 |
| Accept or Dismiss without Learn | no memory entry is created or changed | MAR-AC25 (verification) |
| Memory content contains a secret or an injection attempt | secret redacted on save; content enters prompts only as untrusted data | MAR-AC24, MAR-AC27 |
| Memory store unavailable at run start | the run continues with no memory; the log says "memory unavailable" | MAR-AC27 (log line) |
| Learned dismissal hides a genuinely new issue at the same place | the suppression is listed in the trace with the memory id; the user archives the entry | MAR-AC29, MAR-AC34 |
| Code moved, so a learned dismissal no longer overlaps the new lines | not suppressed; the memory block still informs the model | accepted: line overlap keeps suppression conservative (DEC3) |
| Curator on empty memory | report "Nothing to curate", no proposals | MAR-AC33 |
| Entry edited between dry run and apply | apply refused for that proposal (409), "Run the curator again" | MAR-AC34 |
| Restored entry duplicates its merged replacement | both active; the next dry run proposes the merge again | accepted: restore is exact by design |
| No embedding key configured | search runs in keyword mode, badge "keyword" | MAR-AC31 (DEC2) |
| Reply without a GitHub token, or on a line outside the diff | inline error from the existing comment route ("Connect a GitHub token to post comments." / GitHub 422 text) | MAR-AC35 |
| Run request rate limit (10 per minute) reached | toast with the 429 message; nothing started | MAR-AC6 |
| PR head moves after a multi-run | results show what was reviewed at that time | accepted: runs are snapshots |

## Ownership & boundaries

Worktree A: directory `../devdigest-review` (next to the main checkout), its own branch, Postgres database
`devdigest_review` in the shared container, API port 3101, web port 3100. The main checkout's `devdigest` database and
ports 3000/3001 are not used.

**Owned by A (may create and change):**
- `server/src/modules/reviews/**` — the review request, the run executor (parallel execution, memory selection,
  suppression, trace content and redaction), multi-agent run records and reads, estimates, finding grouping, and the
  `learn` finding action. Reply to author reuses the existing comment route in the pulls module unchanged.
- A new memory server module (its own new folder under `server/src/modules/`) and its line in the module registry.
- The next database migration (created first; see Merge order).
- `reviewer-core` — only the memory prompt section (untrusted wrapping) and, if not already exposed, per-call usage in
  the review outcome (DEC4).
- Client: the PR detail route `client/src/app/repos/[repoId]/pulls/[number]/**` (header picker, FindingCard Learn and
  Reply, Agent runs link), the run-trace drawer — which A moves to a shared location so the PR page, the Multi-Agent
  Review page and B's CI links all open the same drawer — dashboard PR rows
  `client/src/app/repos/[repoId]/pulls/_components/PRRow/**`, new route folders whose URLs start with `/multi-agent` or
  `/memory` (matching `client/src/components/app-shell/helpers.ts:31,39`), new data-access modules for multi-runs,
  estimates and memory, and the Agent Editor **header** Run Review control only.
- Messages: `client/messages/en/runs.json`, `prReview.json`, `memory.json`, and new namespaces for these screens.

**Shared contracts and who may change them** (identical table in `specs/export-to-ci.md`):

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

**A must not touch:** `server/src/modules/ci/**`, `agent-runner/**`, the CI Runs page (`/ci-runs`), the Agent
Performance page (`/agent-performance`), the Agent Editor CI and Stats tabs, `contracts/eval-ci.ts`, the AgentStats
block of `contracts/observability.ts`, the GitHub port / adapter / mock files, `client/messages/en/agents.json`, the root
`CLAUDE.md`, the Compose Review drawer, and `docs/retros/ledger.md` (the retro row is written once on `main` after both
merges, DC9).

## Merge order & verification commands

Run from the main checkout root. A merges first because it adds the multi-run link, the shared trace drawer and keeps
the per-agent finding attribution that B's ingest and Per-Agent Stats read.

```bash
# Isolated runtime for worktree A (once; two terminals for the dev servers)
docker exec devdigest-postgres psql -U devdigest -d devdigest -c 'CREATE DATABASE devdigest_review'
export DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_review API_PORT=3101 WEB_PORT=3100
(cd ../devdigest-review/server && pnpm db:migrate && pnpm db:seed)
(cd ../devdigest-review/server && pnpm dev)                                                   # terminal 1: API :3101
(cd ../devdigest-review/client && NEXT_PUBLIC_API_BASE=http://localhost:3101 pnpm exec next dev -p 3100)  # terminal 2

# Checks in worktree A (all green before the PR)
(cd ../devdigest-review/server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' \
  && pnpm exec vitest run .it.test && pnpm arch:check && pnpm verify:l06)
(cd ../devdigest-review/reviewer-core && npm run typecheck && npm test)
(cd ../devdigest-review/client && pnpm typecheck && pnpm lint && pnpm test)   # then: no IntlError in the test stderr
(cd ../devdigest-review/mcp-server && pnpm typecheck && pnpm test)
(cd ../devdigest-review/evals && pnpm eval:quality)   # plus the root CLAUDE.md mapping if any .claude/ file changed

# File-overlap check between the worktrees (expect only rows of the shared table)
comm -12 <(git -C ../devdigest-review diff --name-only origin/main...HEAD | sort) \
         <(git -C ../devdigest-ci diff --name-only origin/main...HEAD | sort)

# Product-language check on A's changes (expect no output).
# FORBIDDEN holds the owner's word list (checklist item P13), kept outside the repository.
git -C ../devdigest-review diff origin/main...HEAD | grep -n -i -E "$FORBIDDEN"
git -C ../devdigest-review log origin/main..HEAD --format=%B | grep -n -i -E "$FORBIDDEN"

# After A's PR is merged into main: update B and regenerate its migration
git -C ../devdigest-ci fetch origin && git -C ../devdigest-ci merge origin/main
#   expected conflicts only: client/src/vendor/ui/nav.ts, server/src/modules/index.ts,
#   server/src/db/migrations/meta/_journal.json, server/src/vendor/shared/contracts/trace.ts (+ client mirror),
#   the INSIGHTS files; B re-points its CI trace links to the drawer's shared location
#   B deletes its own generated migration SQL + snapshot + journal entry, then: (cd server && pnpm db:generate)
#   then B re-runs its own checks; after B merges, run every check above on main and check the sidebar GLOBAL section
```

## Delivery checks

Process items, not EARS criteria. Each is closed with evidence (command output, link, screenshot or ledger row).

| ID | Check | Evidence |
|---|---|---|
| DC1 | This spec is written by the spec-creator agent and Approved by the owner before planning | Status line |
| DC2 | The plan `docs/plans/multi-agent-review.md` comes from the implementation-planner, keeps the implementation simple (reuse the review request, run executor, run bus, drawer, live log, finding card, eval case editor, existing tables and contracts), uses ≤ 5 implementers, and implementers write no tests | plan file |
| DC3 | One test-writer pass after the implementation wave covers the P1 rows; P2 and P3 rows are verified by UI check or command where no test exists (DEC19) | plan file · test files |
| DC4 | Execution through `/run-plan` in its own Claude Code session inside worktree A | session log |
| DC5 | Fix loop ≤ 2 rounds (≤ 2 fixer subagents); then architecture-reviewer, then plan-verifier with an AC → task → test → commit matrix | reviewer + verifier reports |
| DC6 | Worktree A uses `devdigest_review`, API 3101 and web 3100 only; B uses its own | commands above, `ps`/`lsof` output |
| DC7 | All checks in "Merge order & verification commands" green in worktree A before its PR | command output |
| DC8 | File overlap with worktree B = only rows of the shared table | `comm` output |
| DC9 | After both merges, one `/workflow-retro` row in `docs/retros/ledger.md` with measured tokens, cost, wall-clock from start to green merge, overlap period of the two runs, conflict count, human review time and re-run count — no invented sequential estimate | ledger row |
| DC10 | No word from the owner's product-language list (P13) in names, commits, PR, spec or code | grep commands above |
| DC11 | The owner pushes the branch once and opens one PR (A → `main`); B's PR is stacked on A | PR link |
| DC12 | Measured on the same demo PR: one agent vs three agents — wall-clock, tokens in/out, cost per agent and total from the traces, compared with the provider dashboard; recorded as measured, not fitted to "3×" | table in the PR description |
| DC13 | Memory effect measured: run agent X on a PR, dismiss finding F and Learn it, re-run X on the same PR → F absent from findings and present under "suppressed" in the trace; both run ids recorded | run ids + trace screenshot |
| DC14 | Screenshots of Configure run, Columns, Tabs, disagreement block, picker (PR header, row, Agent Editor), trace drawer and Memory, side by side with the design | screenshots |
| DC15 | The demo shows live statuses, grouped findings and disagreements on one multi-agent run (the owner records the video) | recording |
| DC16 | After B is merged, both features work on `main`: one multi-agent run, one Learn → re-run, and B's own flow; the sidebar GLOBAL section shows all four items with correct active states | checklist + screenshots |

## Coverage of the confirmed criteria

| Criterion | Covered by |
|---|---|
| A1 | MAR-AC5, MAR-AC6 |
| A2 | MAR-AC8, MAR-AC9, MAR-AC10 |
| A3 | MAR-AC1, MAR-AC2 |
| A4 | MAR-AC1, MAR-AC11, MAR-AC20 |
| A5 | MAR-AC16 |
| A6 | MAR-AC17, MAR-AC18 |
| A7 | MAR-AC12, MAR-AC13, MAR-AC14 |
| A8 | MAR-AC15 |
| A9 | MAR-AC14, MAR-AC22, MAR-AC28 |
| A10 | MAR-AC11 |
| A11 | MAR-AC20 |
| A12 | MAR-AC3, MAR-AC13 |
| A13 | MAR-AC22 |
| A14 | DC12 |
| A15 | Non-functional "Design fidelity", DC14 |
| A16 | MAR-AC9, MAR-AC23, DC12 |
| A17 | Ownership & boundaries, Non-goals, DC8 |
| M1 | MAR-AC25 |
| M2 | MAR-AC27, MAR-AC28 |
| M3 | MAR-AC29, DC13 |
| M4 | MAR-AC26, MAR-AC25 |
| M5 | MAR-AC33, MAR-AC34 |
| M7 | MAR-AC30, MAR-AC31, MAR-AC32 |
| D1 (Memory, Multi-Agent Review) | MAR-AC11, MAR-AC30, DC16 |
| D2 | MAR-AC8, MAR-AC9 |
| D3 | MAR-AC11, MAR-AC12, MAR-AC15, MAR-AC17, MAR-AC18, MAR-AC19 |
| D4 | MAR-AC5, MAR-AC7 |
| D5 | MAR-AC20 |
| D6 | MAR-AC28, MAR-AC14, MAR-AC21 |
| D11 | MAR-AC15, MAR-AC25, MAR-AC35 (Accept, Dismiss, Turn into eval case reused as shipped) |
| D12 | MAR-AC30, MAR-AC31, MAR-AC32, MAR-AC33, MAR-AC34 |
| O1, O2, O5, O6, P3–P11, P13, P14, H2–H4 | DC1–DC16 |

## Decisions

Owner answers of 2026-12-20; every proposed default was accepted as written. No open question remains.

- DEC1 — Reply to author is in scope: it posts the typed text as one GitHub review comment on the finding's file and
  line through the existing `POST /pulls/:id/comments` route (`server/src/modules/pulls/routes.ts:361-397`); no threads
  or edits.
- DEC2 — Memory search is keyword-based and always works; semantic ranking is used only when an embedder key is
  configured; the badge shows the mode actually used; the header reads "{n} entries · last curated {date | never}"
  instead of "pgvector · curated nightly".
- DEC3 — A dismissed and learned finding is kept out by both the memory prompt block and a deterministic suppression
  after the grounding gate (same file, overlapping lines, similar substance per MAR-AC16); suppressed findings are not
  stored and are listed in the trace with the memory id.
- DEC4 — The shared table gains the rows for `trace.ts` (shared by field), `review-api.ts` (A), the reviewer-core memory
  prompt section (A) and the INSIGHTS files (shared append-only); `specs/export-to-ci.md` carries the same rows. B's
  additional rows (shared trace drawer moved by A, GitHub port / adapter / mock additions, two `agents.json` tab-label
  keys and the root `CLAUDE.md` `agent-runner/` row, all B) are mirrored here.
- DEC5 — Learn is shown on every FindingCard but enabled only on accepted or dismissed findings (tooltip "Accept or
  dismiss first"); its dialog prefills content from the decision ("Do not flag “{title}” in {file} — dismissed on PR
  #{n}" / "Flag “{title}” in {file} — accepted on PR #{n}"), kind `learning` for a dismissal and `convention` for an
  acceptance, scope `repo`, confidence 90 %; choosing `global` or `team` reveals the confirmation checkbox "Apply to
  every repository in this workspace", which must be ticked to save.
- DEC6 — An agent's estimate is the mean of its last 10 completed runs, whatever model they used.
- DEC7 — When some agent costs of a multi-run are unknown, the total reads "≥ ${sum of known}" with a tooltip naming
  those agents; unknown is never counted as $0.
- DEC8 — The meta row reads "{n} agents · parallel fan-out · {s}s total · ${cost}", where total is measured wall-clock
  from start to the last agent's end.
- DEC9 — Agent colour is a stable colour from the design's five-colour palette by agent creation order; the icon is Cpu;
  no new agent fields.
- DEC10 — The Configure run dropdown lists the active repository's PRs whose status is not `stale`, `closed` or
  `merged`, newest first.
- DEC11 — In a dashboard row the picker starts the run on that row's PR and shows the toast "Started {n} agents on #{N}
  · Open"; in the Agent Editor header it opens Configure run with the checked agents preselected and no PR chosen.
- DEC12 — "Start new review" is a primary button next to "Configure run" in the results header and opens a blank
  Configure run ("Configure run" stays prefilled); a "Recent runs" select in the header lists the last 10 as
  "{repo} #{N} · {time} · {n} agents".
- DEC13 — Substance is similar when two findings share their category or their normalised titles share ≥ 30 % of their
  words (Jaccard ≥ 0.3); groups are transitive; thresholds are fixed and documented.
- DEC14 — `repo` applies only to runs on that repository; `global` and `team` apply to every repository of the
  workspace (`team` marks a team or process decision, `global` a technical rule; retrieval treats them alike); every
  entry applies to all agents, and provenance keeps the agent that raised the finding.
- DEC15 — The curator runs on demand only ("Run curator" on the Memory screen opens the dry-run panel); stale = unused
  for > 60 days (or never used and created > 60 days ago); conflicting = two active entries in overlapping scope
  anchored to the same file and substance with opposite decisions; archived entries are kept (no purge in this feature)
  and shown with Restore under a "Show archived" toggle in the Freshness group.
- DEC16 — Retrieval takes ≤ 8 entries and ≤ 1,500 estimated tokens; an entry is relevant when it is anchored to a
  changed file or shares ≥ 2 significant terms (identifiers, path segments) with the changed paths or hunk text;
  ranking is anchor match, then confidence, then last use.
- DEC17 — Redaction covers stored and streamed trace prompt blocks, raw output, log lines and memory content; finding
  title, rationale and evidence are not redacted in this feature (accepted risk).
- DEC18 — At most 10 agents per multi-agent run, all started at once, no queue.
- DEC19 — Implementers write no tests; one test-writer pass after the implementation wave covers the P1 rows; P2 and
  P3 rows are verified by UI check or command where no test exists.

## Traceability

Filled after implementation from the plan-verifier's final matrix; the live copy until then is the AC coverage table in
`docs/plans/multi-agent-review.md`.

From the final plan-verifier matrix (`docs/plans/multi-agent-review.verify.md`, 2026-12-21). Short paths: `mar.it` = `server/test/multi-agent-run.it.test.ts`, `mem.it` = `server/test/memory.it.test.ts`, `ex.test` = `server/test/reviews-multi-agent-executor.test.ts`, `ma/` = `client/src/app/multi-agent/_components/`, `pr/` = `client/src/app/repos/[repoId]/pulls/[number]/_components/`, `shots/` = `specs/assets/multi-agent-review/screens/`. All 35 ACs closed.

| AC-ID | Plan task | Test / check | Commit (impl / test) | Status |
|---|---|---|---|---|
| MAR-AC1 | T1, T4 | `mar.it:181-237` (`llm.finished` 0 at response, runs linked by `multiRunId`); `mar.it:288-318` (400 for >10, duplicate, none, unknown, other-workspace ids; nothing created) | 8bc7571 / 9a291e1, 99dcf19 | closed |
| MAR-AC2 | T4 | `ex.test:191-209` (3 started, 0 finished; `gitDiff` called once; one log line) | 8bc7571 / 9a291e1 | closed |
| MAR-AC3 | T4 | `ex.test:211-227` (done/failed/done, 2 reviews stored); `ex.test:324-337` (cancel); `mar.it:267-285` | 8bc7571 / 9a291e1, 2636a0b | closed |
| MAR-AC4 | T4 | `mar.it:251-265` (agentId), `mar.it:320-336` (all: one run per enabled agent, `multi_run_id` null, no parent) | 8bc7571 / 9a291e1, 99dcf19 | closed |
| MAR-AC5 | T3 | `AgentPicker.test.tsx:49-84` (enabled only, checked, "~12s", "no history", one Select all/Clear link, "Select an agent" disabled, "Run Security", "Run multi-agent review (2)", link to /agents); `:86-107` (title, Escape returns focus); `PrDetailHeader.test.tsx:80` (header trigger "Run Review") | 8bc7571, 1709627 / 8bc7571, 1709627 | closed |
| MAR-AC6 | T3, T4 | `PrDetailHeader.test.tsx:62-90` (one POST `/pulls/pr1/review {agentIds:[a1,a2]}`); `AgentPicker.test.tsx:80-81` (subset `["a2"]`); `RunStatus.test.tsx:53-62` (link `/multi-agent?run=…`, none for single run) | 8bc7571, 1709627 / 1709627 | closed |
| MAR-AC7 | T3, T5 | `PRRow.test.tsx:31-56` checks only that the "Run Review" trigger exists; `ma/ConfigureRun/helpers.test.ts:79-86` (URL agents preselected, helper only); no screenshot of row or Agent Editor; `PRRow.test.tsx:94` (POST {agentIds}, toast with Open → /multi-agent?run=), `agents/[id]/page.test.tsx:57`, `MultiAgentView.test.tsx:137` | 8bc7571, 1709627 / 1709627, a3f68ff | closed |
| MAR-AC8 | T5 | `ConfigureRun.test.tsx:63-108` (no-PR state "Pick a pull request first", "#12 · Title 12" newest first with merged hidden, card estimate "8.2s · $0.06", Select all/Clear all, "Run 1 agent", "Select agents" disabled); `helpers.test.ts:57-69` (DEC10); `shots/configure-run.png` (step labels) | 8bc7571, 1709627 / 8bc7571, 694a445, 1709627 | closed |
| MAR-AC9 | T3, T4, T5 | `server/test/reviews-estimates.test.ts:12-38` (last 10, null costs left out, no history → null); `ma/ConfigureRun/helpers.test.ts:34-53` (max/sum, null); `ConfigureRun.test.tsx:94-96` ("≈ 8.2s · $0.20 · parallel fan-out", "no history") | 8bc7571 / 9a291e1, 694a445, 1709627 | closed |
| MAR-AC10 | T5 | `ConfigureRun.test.tsx:110-131` (PR synced, POST `/pulls/p2/review {agentIds:[a1,a3]}`, `onStarted("mr9")`) | 8bc7571 / 694a445, 1709627 | closed |
| MAR-AC11 | T4, T5 | `MultiAgentView.test.tsx:69-92`, `:113-120`; `mar.it:235-236`; `shots/columns.png` (GLOBAL item active) | 8bc7571, 1709627 / 694a445, 1709627 | closed |
| MAR-AC12 | T5 | `MultiAgentView.test.tsx:75-96` (breadcrumb, "2 selected agents · parallel", meta row, `?view` kept in URL); `ColumnsView.test.tsx:9-44`; `shots/columns.png`; `mar.it:273` (GET /agents oldest first; fails without the fix), `multi-agent/helpers.test.ts:7,16` | 8bc7571, 1709627, 2d59e59 / 694a445, 1709627, f3cc673, a3f68ff | closed |
| MAR-AC13 | T4, T5 | `mar.it:199-209` (running → done columns); `mar.it:275-277` (statuses change independently); `ColumnsView.test.tsx:28,36`; tab status visible in `tabs-and-disagreements.png` | 95cdc10, 8bc7571 / 9a291e1, 3847cf4, 412a1e4 | closed |
| MAR-AC14 | T3, T5 | `MultiAgentView.test.tsx:97-111` (drawer "Agent run · Security" for `?trace=`); `ColumnsView.test.tsx:40-43`; `TabsView.test.tsx:43-44`; `RunTraceDrawer.test.tsx:58-87` (Configuration, Stats, live log); `TraceBody.test.tsx` (Prompt assembly); `shots/agent-trace.png` | 419fcf0, 8bc7571 / 419fcf0, 8bc7571, 1709627 | closed |
| MAR-AC15 | T5 | `TabsView.test.tsx:11-50` (tab per agent with score, summary, "8.2s · $0.06", Accept/Dismiss/Learn/Turn into eval case/Reply to author, View trace); `tabs-and-disagreements.png` (ring, "conf") | 8bc7571, 1709627 / 8bc7571, 1709627 | closed |
| MAR-AC16 | T1, T4 | `server/test/reviews-finding-groups.test.ts:28-72` (overlap, no overlap, different substance, transitive, any input order, originals not mutated); `mar.it:194-197` | 8e6e666, 8bc7571 / 9a291e1 | closed |
| MAR-AC17 | T4, T5 | `reviews-finding-groups.test.ts:73-107`; `Disagreements.test.tsx:28-35` ("CRITICAL" text + own title, "did not flag", "no result"); `tabs-and-disagreements.png` | 8bc7571, 1709627 / 9a291e1, 1709627 | closed |
| MAR-AC18 | T5 | `Disagreements.test.tsx:37-42` (off by default; hides the unanimous group) | 8bc7571 / 694a445, 1709627 | closed |
| MAR-AC19 | T5 | `MultiAgentView.test.tsx:122-134` (title, design body, CTA → `/agents`) | 8bc7571, 1709627 / 1709627 | closed |
| MAR-AC20 | T3 | `RunHistory.test.tsx:171-181`; `ReviewRunAccordion.test.tsx:58-67` | 8bc7571 / 1709627 | closed |
| MAR-AC21 | T3, T4 | `mar.it:267-285` (`running, cancelled, running` → `done, cancelled, done`); `ex.test:324-337`; `RunTraceDrawer.test.tsx:89-102` | 8bc7571 / 9a291e1, 8bc7571 | closed |
| MAR-AC22 | T1, T3, T4 | `reviewer-core/test/run.test.ts` (calls, sections, grounding "2/3 passed", dropped); `server/test/reviews-trace.test.ts:20-57`; `ex.test:267-270`; `TraceBody.test.tsx` observability test ("800→120", "$0.002", "900 ms", "1/2 passed", "Ghost line" + reason, "~22 tokens"); `shots/agent-trace.png` | 8e6e666, 8bc7571 / 4ff90b0, 9a291e1, 1709627 | closed |
| MAR-AC23 | T3, T4, T5 | `mar.it:229-230` (sum 0.02); `mar.it:239-249` (all unknown → null, `cost_complete` false); `ColumnsView.test.tsx:38` ("— · —"); `mar.it:257` (known + unknown cost → sum, cost_complete false), `RunResults.test.tsx:39,68` ("≥ $0.06" + tooltip, "—") | 8bc7571, 2d59e59 / 9a291e1, 1709627, a3f68ff | closed |
| MAR-AC24 | T1, T2, T4 | `server/test/redact.test.ts:27-38` (all 13 spec types); `ex.test:312-322` (trace + bus events); `reviews-trace.test.ts:59-74` (input to the model untouched); `mem.it:196-204` | 8e6e666, 8bc7571, 42ec6dc / 9a291e1, 2636a0b | closed |
| MAR-AC25 | T2, T4, T5 | `mem.it:159-185`; `mem.it:335-377` (finding, run, multi-run, agent id/name, repo, PR, decision, file/lines, title, category, severity; history `created` by user at time); `mem.it:379-387`; `LearnDialog.test.tsx:43-108` | efb71b9, 8bc7571 / 9a291e1, 99dcf19, 694a445 | closed |
| MAR-AC26 | T2, T4, T5 | `mem.it:206-227` (422 `wide_scope_unconfirmed` for Learn and Edit); `LearnDialog.test.tsx:110-136` (checkbox "Apply to every repository in this workspace"; Save disabled until ticked) | 95cdc10, efb71b9, 42ec6dc / 9a291e1, 694a445 | closed |
| MAR-AC27 | T1, T2, T4 | `server/test/memory-relevance.test.ts:42-80`; `reviewer-core/test/prompt.test.ts` (wrapped as untrusted, cannot close the delimiter); `ex.test:238-261`; `mem.it:427-492` (only the relevant entry gets `last_used_at` = run start; unrelated and foreign stay null; trace and memory block equal the selection) | efb71b9, 8e6e666, 8bc7571 / 9a291e1, 4ff90b0, 99dcf19 | closed |
| MAR-AC28 | T3 | `TraceBody.test.tsx` ("1 item"; "[convention · repo] rate-limit public endpoints"); `agent-trace.png` ("Memory pulled 0 items") | 419fcf0, 8bc7571 / 1709627 | closed |
| MAR-AC29 | T1, T2, T4 | `server/test/reviews-suppression.test.ts:45-130`; `ex.test:238-266` (`suppressed[]` with `mem-9`, `findingsCount` 1); `ex.test:273-310` | 8bc7571, 2bf79c9, 42ec6dc / 9a291e1, 99dcf19, 2636a0b | closed |
| MAR-AC30 | T2 | `MemoryView.test.tsx:92-135` (markdown, PR chips, "used 2026-05-20", header, untick to none, `include_stale`); `shots/memory.png` (pill, badge, conf, counts, GLOBAL "Memory" active) | efb71b9, 1709627 / 1709627 | closed |
| MAR-AC31 | T2 | `mem.it:522-543` (keyword: only matches, best first); `mem.it:545-554` (semantic) | efb71b9 / 99dcf19 | closed |
| MAR-AC32 | T2 | `mem.it:558-600` (fields updated; `edited` event with by/at; empty edit refused; Delete adds `archived` event); `shots/memory.png` (detail pane) | efb71b9 / 99dcf19 | closed |
| MAR-AC33 | T1, T2 | `server/test/memory-curator.test.ts:45-153`; `mem.it:263-274` (rows identical after dry run); `mem.it:311-321` | efb71b9, 42ec6dc / 9a291e1, 2636a0b | closed |
| MAR-AC34 | T2 | `mem.it:229-252` (archive, excluded, restore unchanged); `mem.it:276-309` (409, then `removed: 2`, one active); `mem.it:588-597` (Delete event); `memory-curator.test.ts:156-163` (union, domain only); `mem.it:606` (merged history: by/at/reason/related_ids, union of sources), `mem.it:670` (conflict side), `MemoryView.test.tsx:137` (Show archived → Restore) | efb71b9, 42ec6dc / 9a291e1, 99dcf19, a3f68ff | closed |
| MAR-AC35 | T5 | `server/test/finding-reply.it.test.ts:120-163` (mock GitHub: one comment at path/line/head SHA; error 400 `github_comment_failed` with GitHub's message, nothing saved); `LearnDialog.test.tsx:158-200` | 8bc7571 / 99dcf19, 694a445 | closed |

## Self-check
- [x] Every AC has an ID, a priority and a verification hint
- [x] Every AC is one EARS sentence with one trigger and one observable response (screen-state rows MAR-AC8, MAR-AC12 describe one rendered state each)
- [x] Every input in a criterion has a row in Inputs & provenance
- [x] Every budget has an explicit unit
- [x] Every edge case maps to an AC or is marked "accepted" with a reason
- [x] Every design gap is resolved, proposed, or a Non-goal
- [x] No implementation detail (no new paths, function names, layers, task steps); existing paths appear only as evidence, and directory names in Ownership are process boundaries
- [x] Status is Approved: no clarification marker is left and the owner approved on 2026-12-20 (relayed by the main session)
- [x] Traceability table lists every AC-ID
