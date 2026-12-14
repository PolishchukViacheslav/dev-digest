# Spec: Eval Pipeline — regression set for reviewer agents

| Field | Value |
|---|---|
| Status | Approved 2026-12-13 by the product owner: all five proposed defaults accepted; delivered in two phases (see Delivery phases). Amended 2026-12-14 after the PR review: Phase 3 brings Run case, Run all evals, New eval case (case editor), per-row run/edit/delete and the Skill Editor Evals tab into scope (EP-AC34…EP-AC47, decisions A15–A20). |
| Owner | Product owner (decisions relayed by the main session) |
| Date | 2026-12-13 · updated 2026-12-14 |
| Packages | server · client · shared contracts (`@devdigest/shared`: server source + client manual copy). reviewer-core is used as is (consumer only). |
| Related | Reference implementation on branch `upstream/full-functionality` (`specs/12-eval-pipeline.md`, `server/src/modules/eval/*`), used for decisions only. Plan to come: `docs/plans/eval-pipeline.md`. Design: mockups 1–7 in `specs/assets/eval-pipeline/mockup-N-*.jpg` (D5). |
| AC prefix | EP |

## Problem & goals

An agent's behaviour depends on its system prompt, its model and its attached skills, and all three can be edited in the
AgentEditor. Nothing tells the owner whether an edit made the agent better or worse. Today the only check is to rerun
reviews by hand and compare findings by eye: slow, not repeatable, and without numbers.

Reviewers already label findings: they accept real ones and dismiss noise (`server/src/modules/reviews/routes.ts:144-151`,
stored as `accepted_at` / `dismissed_at`). This feature turns those labels into a **frozen regression set per agent**,
runs the agent on that set on demand, and scores it **in code**, with no LLM judge.

Goals (observable):
1. One action turns a triaged finding into an eval case, which the user reviews and edits before saving.
2. A run executes on a frozen snapshot of the cases and the agent config. Later edits never change a past run.
3. Every run shows recall, precision, citation pass rate, the number of invalid citations, pass x/y, model, agent (prompt) version, dataset version, cost and duration.
4. Two runs can be compared by metric deltas and by the diff of their system prompts.
5. A prompt change visibly moves a metric (Sensitivity test). `cd server && pnpm verify:l06` proves the mechanics without calling a model.
6. One case can be run on its own, saved or not, and its result (pass/fail, expected vs got, duration, cost) is shown where the case is edited (Phase 3).
7. Cases can be written by hand (pasted diff, expectation, file and line range), and a skill has its own case set and runs, executed by a chosen agent (Phase 3).

## Non-goals (Won't for now)

- An LLM judge for matching, or any score of explanation quality. That would be a separate metric.
- The harness eval package at the repo root (`evals/`, skills and agents of Claude Code itself). It is a separate feature with its own docs; this spec covers the product's reviewer agents and skills only.
- Editing the frozen input of a case built from a finding (its diff stays as captured; EP-AC40). Manual and curated cases may be edited.
- "Run all agents" (mockup 2), "Promote v7" (mockup 4), and the agent switcher and "30 days" filter (mockup 3).
- Trend tooltips with trials, repeated trials or significance tests. No git-push gate, and no CI or merge gating on metrics.
- Automatic runs (on prompt save, after a review, on a schedule). "Run on save" is a user-chosen single-case run, not an automatic one. Eval executions do not appear in PR timelines, agent statistics or cost views.
- A run history page, trend or Compare for skills. A skill's runs are listed only to show progress and the latest outcomes.
- "Learn" and "Reply to author" on FindingCard. Mockup 1 shows them, but they do not exist today (`client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:113-134`).
- MCP tools and e2e browser flows for evals.

## Users & flows

**Actor:** the agent owner in the DevDigest studio, in a single workspace with no roles.

**Flow A: finding → case**
1. On a PR, a finding that is accepted or dismissed shows **Turn into eval case** after Dismiss (EP-AC1).
2. The action opens a **preview** in the mockup 6 layout and stores nothing. The preview shows:
   - a proposed name (the finding title as a slug);
   - read-only Diff · Files · PR meta tabs with the frozen fragment;
   - the editable expectation JSON (type, file, start and end line, and informational severity, category and title), with a "valid JSON" indicator.

   An accepted finding gives `must_find`. A dismissed finding gives a **Draft** `must_not_flag`, and Save needs the confirmation "The agent must not flag this location" (EP-AC2, EP-AC4).
3. Save stores the case under the agent that produced the finding. The case shows up in that agent's **Evals** tab (EP-AC3, EP-AC7).

**Flow B: run → metrics → compare**
1. In AgentEditor → **Evals** (mockup 5), the owner clicks **Run evals**. The API snapshots the cases and the config and answers 202. The tab shows progress as done/total (EP-AC8, EP-AC31).
2. When the run is done, tiles show recall, precision, citation pass rate with "N invalid", and pass x/y, each with its delta. Each case row shows its outcome (EP-AC7, EP-AC15).
3. The owner edits the system prompt, which creates a new agent version, and runs again.
4. In the run history, the owner ticks two runs and clicks **Compare** (mockup 4). The view shows metric and cost deltas, the system prompt diff, and any dataset or config difference (EP-AC17, EP-AC27).
5. The **Eval Dashboard** (sidebar, mockup 2) lists each agent's latest run and the recent runs. Clicking an agent opens its eval page (mockup 3) with a callout, a trend chart and the history (EP-AC28 to EP-AC30).

**Flow C: one case, edited and run on its own (Phase 3)**
1. In the "Turn into eval case" preview, the footer is Cancel · **Run case** · Save. Run case runs the current draft (the edited name and expectation, the frozen fragment) once against the producing agent and stores nothing. The preview shows "Last run passed · expected ≥ 1 finding at src/config.ts:12, got 1 · 1.8s · $0.02", a running state while it executes, or the error (EP-AC34).
2. On the agent Evals tab the cases header reads "Eval cases · N / M passing" with **Run all evals** and **New eval case** (EP-AC36). Each row has run, edit and delete (EP-AC35, EP-AC41).
3. New eval case and Edit open the **case editor** (mockup 6): Name, Input tabs Diff · Files · PR meta, an expectation editor (type, file, start and end line) kept in sync with the Expected output JSON ("valid JSON", "Finding skeleton"), a "Run on save" toggle, and Cancel · Run case · Save (EP-AC37 to EP-AC40, EP-AC45).

**Flow D: skill evals (Phase 3)**
1. The Skill Editor has an **Evals** tab (mockup 7) with the same case list, an agent picker, Run all evals and New eval case; the header has **Run on evals** (EP-AC41, EP-AC46).
2. A skill's cases run with the chosen agent's config and only that skill attached, and are stored under the skill (EP-AC42, EP-AC43).

UI states:
- Loading: skeleton.
- No cases: points to "Turn into eval case"; Run disabled.
- Never run: no metric values (EP-AC32).
- Running: progress shown; Run disabled (EP-AC31).
- Completed: errored cases counted apart.
- Failed: the reason, with "—" for metrics (EP-AC23, EP-AC26).
- Load error: inline `role="alert"` with Retry.

```mermaid
sequenceDiagram
  actor U as Agent owner
  participant A as API (evals)
  participant E as Review engine (reviewer-core)
  participant L as LLM provider
  U->>A: POST /agents/:id/eval-runs
  A->>A: snapshot cases + agent config, dataset version, store run (running)
  A-->>U: 202 EvalRunSummary
  loop every snapshotted case (at most 3 in parallel)
    A->>E: frozen diff + snapshotted prompt and skills
    E->>L: structured review (1 call + up to 2 retries)
    L-->>E: findings (untrusted)
    E-->>A: kept + dropped (grounding gate), tokens, cost
    A->>A: match kept findings to the expectation (code only), store case result
  end
  A->>A: metrics, cost, duration, status
  U->>A: GET run (polled while running)
```

## Design sources & gaps found

| Source | What it shows |
|---|---|
| Mockup 1, FindingCard | Accept · Dismiss · Learn · **Turn into eval case** · Reply to author on an expanded finding. |
| Mockup 2, Eval Dashboard | Sidebar item. Agent cards with model, "Last run v7 · time · 17/20 pass", a sparkline and recall/prec/cite. A "Recent eval runs · all agents" table. "Run all agents". |
| Mockup 3, agent eval page | Tiles with deltas, the callout "Precision dipped 2pts on v7…", a metric trend, and recent runs with checkboxes, Compare and a cost column. |
| Mockup 4, Compare v6 → v7 | Recall, precision, citation and cost as old → new with a delta; the system prompt diff; Close and Promote. |
| Mockup 5, AgentEditor Evals tab | Four tiles (traces passed 17/20). "Eval cases 3/5 passing". Rows with status, "expected 1 finding, got 1", a severity · category tag, and run/edit/delete. |
| Mockup 6, case modal | Name; input tabs Diff/Files/PR meta; expected output JSON with "valid JSON"; Cancel / Run case / Save; "Run on save". |
| Mockup 7, skill Evals tab | Skill editor header with "Run on evals"; Evals tab: "Eval cases 17 / 20 passing", Run all evals, New eval case, the same rows as mockup 5. |
| `server/src/db/schema/eval.ts:7-34` | `eval_cases` (owner_kind/owner_id, input_*, expected_output) and `eval_runs`. `eval_runs` holds **one row per case execution**: no run grouping, snapshot, dataset version, agent version, model or status. No code reads or writes either table. |
| `server/src/vendor/shared/contracts/eval-ci.ts:19-91`, `knowledge.ts:109-141` | Reserved `EvalCaseInput`, `EvalRunRecord`, `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard`, `EvalRun`, `EvalCase`. Nothing outside the two `vendor/shared` copies uses them, and the copies are identical today. |
| `reviewer-core/src/grounding.ts:52-80`, `review/run.ts:269-303` | The grounding gate keeps a finding only if its file is in the diff and its lines touch a hunk; full-file kinds only need the file (`grounding.ts:16`). The engine returns kept findings, `dropped[]`, tokens, and `costUsd` (null if any price is unknown). |
| `client/messages/en/eval.json`, `shell.json`, `components/app-shell/helpers.ts:38` | Eval strings and the `/eval` nav key exist. `vendor/ui/nav.ts` has no Eval Dashboard item. |

Gaps and how each is closed:
- **G1.** The reserved `eval_runs` cannot hold a set-level run → reshape it with a **new** migration (D3); see EP-AC11.
- **G2.** The agent version does not capture skills: linking one does not bump it (`server/src/modules/agents/service.ts:160-172`, `helpers.ts:59-86`), and seeded agents have no v1 row in `agent_versions` (`server/src/db/seed.ts:248-251`) → the run snapshots the full config (EP-AC8, EP-AC11).
- **G3.** The mockups count expected findings, but a case here is one location → the row reads "expects a match at file:lines · got N" (EP-AC7).
- **G4.** The mockup callout asserts a cause → the callout names cases only when their outcome changed (EP-AC30).
- **G5.** No mockup shows the running, empty, errored or failed state → EP-AC23, EP-AC31, EP-AC32.
- **G6.** "17/20 pass" is unclear once cases error → pass = passed ÷ scored, with errored shown apart.
- **G7.** Cost can be unknown → shown as "—", with a null delta (EP-AC17).
- **G8.** Comparing runs over different datasets is not designed → EP-AC27.
- **G9.** The mockups say "Citation accuracy", but the request asks for the grounding pass rate and the invalid-citation count → the tile shows both (EP-AC15).
- **G10.** Run all agents, Promote, Learn and Reply → Non-goals. (Run case, Run on save and New eval case moved into scope in Phase 3.)
- **G11.** Mockups 5–7 count "expected 1 finding, got 1", but a case is one location → the row and the run banner read "expected ≥ 1 finding at file:lines, got N" (`must_find`) or "expected 0 findings at file:lines, got N" (`must_not_flag`), N = kept findings at that location (EP-AC34, EP-AC41).
- **G12.** No mockup says what Run case does with an unsaved draft → it runs without storing anything (A15).
- **G13.** Mockup 7 does not say which agent executes a skill's cases → a chosen agent with only that skill attached (A16).
- **G14.** Single-case and skill runs would mix with agent runs in histories and dataset versions → runs carry a kind and an owner (A17, EP-AC43).
- **G15.** Mockup 6's Files tab has no defined content for a pasted diff → it lists the files found in the diff headers; the server derives them the same way (A19).

## Inputs & provenance

| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| Finding: file, lines, severity, category, title, `accepted_at`/`dismissed_at` | Reviews module | An earlier review and triage | untrusted (model output) | Other workspace → 404; untriaged → 422 (EP-AC22) |
| Producing agent | `reviews.agent_id` of the finding's review | An earlier review | trusted | Null (seeded demo reviews) → 422 (EP-AC22) |
| Diff of the finding's file | The diff source reviews use: git diff, else the stored `pr_files.patch` (`server/src/modules/reviews/diff-loader.ts:12-44`) | Preview and save | untrusted | No patch for the file → 422 (EP-AC22) |
| PR title and description | GitHub sync | Preview and save; frozen into the case | untrusted | Empty → section omitted |
| Name, notes, expectation edits | User | Preview, save, edit | user input, validated | Invalid → 422 (EP-AC5) |
| Curated case set | Seed fixtures written by the team | Seed time | trusted | Seed not run → empty set (EP-AC6) |
| Agent config: version, provider, model, system prompt, strategy | Agents module | Run start (snapshot) | trusted | Unknown agent → 404 |
| Enabled attached skills: id, name, version, body | Skills linked to the agent | Run start (snapshot) | trusted (user-authored) | None → no skills section |
| Provider API key | Container secrets | Run start | secret, never logged | Absent → 500 `config_error`, no run (EP-AC24) |
| Model output per case | LLM, through the review engine | Run time | **untrusted** | Error, or still invalid after retries → case errored (EP-AC23) |
| Kept and dropped findings, tokens, cost | Review engine | Run time | computed | Unknown cost → null (EP-AC25) |
| Stored runs | This feature | Finished runs | own data | None → empty states (EP-AC32) |
| Manual case input: pasted unified diff, PR title and description | User (case editor) | New eval case, edit of a manual case, Run case on a draft | **untrusted** | Invalid → 422 `invalid_input` naming the field (EP-AC38) |
| Skill under test: id, name, version, body | Skills module | Skill run start (snapshot) | trusted (user-authored) | Unknown skill → 404 |
| Executing agent of a skill run | User choice, else the agent of the skill's latest run, else the first enabled agent | Skill run start | trusted | None → 422 `no_agent` (EP-AC42) |

## Contracts (shape level)

**Matching rule M1.** A kept finding *f* matches expectation *e* when two things hold:
- `f.file == e.file`, an exact, case-sensitive comparison;
- the inclusive line ranges overlap: `max(lo_f, lo_e) ≤ min(hi_f, hi_e)`, where `lo = min(start, end)` and `hi = max(start, end)`.

Only findings that the engine's grounding gate kept are matched.

**Case outcome.** A `must_find` case passes with ≥ 1 match. A `must_not_flag` case passes with 0 matches. An `errored` case failed to execute, and nothing in it is scored.

**Metrics per run**, over the scored cases *S* (the cases that passed or failed):
- `recall` = passed `must_find` in *S* ÷ `must_find` in *S*. Null if the divisor is 0.
- `precision` = TP ÷ (TP + FP), counted per case. TP = `must_find` cases in *S* with ≥ 1 match. FP = `must_not_flag` cases in *S* with ≥ 1 match. Null if TP + FP = 0.
- `citation_pass_rate` = Σ kept ÷ Σ (kept + dropped) over *S*. Null if there are no findings. `invalid_citations` = Σ dropped.
- "Pass x/y" = passed ÷ scored; errored cases are shown apart.
- Ratios display as integer %. A delta is head − base in percentage points, and null if either side is null.

**Limits of M1** (documented and accepted for this version):
- **L1.** It matches a location, not a meaning. A different problem on overlapping lines counts as a match; the right problem cited outside the range does not.
- **L2.** A wide finding matches every expectation it covers, which can inflate recall. The `must_not_flag` cases are the counterweight.
- **L3.** Severity, category and title are not compared.
- **L4.** Findings that match no expectation affect only the citation pass rate. Precision measures flagged expectations, not overall noise.
- **L5.** Paths are compared exactly; renames are not followed.
- **L6.** One run is one sample. In an 8-case set, one case moves recall or precision by 12–25 points, and model nondeterminism alone can do that.

**Dataset version.** A SHA-256 over the snapshotted cases sorted by id. For each case it covers the id, the expectation type, file and start/end line, and an input fingerprint: the SHA-256 of the frozen diff, files, PR title and description. It excludes the name, notes and informational fields, and is shown as 8 hex characters. Two runs have equal versions exactly when they ran the same cases with the same expectations and inputs.

**Run snapshot.** At start the run freezes:
- each case's id, name, expectation and input fingerprint;
- the agent's version, provider, model, system prompt and strategy;
- the enabled skills (id, name, version), in agent order.

Execution and scoring read only the snapshot. Skill bodies are presented as in reviews (`server/src/modules/reviews/run-executor.ts:225-232`).

**Status.**
- A run is `running`, then `completed` (≥ 1 case scored) or `failed` (0 scored).
- A case is `passed`, `failed`, or `errored` with a reason: `provider_error | timeout | invalid_output | budget_exceeded | run_timeout`.

```
Expectation — NEW  { type: 'must_find' | 'must_not_flag', file: string 1..500 (one of the case's files),
  start_line: int ≥ 1, end_line: int ≥ start_line,
  severity: Severity | null, category: FindingCategory | null, title: string ≤ 200 | null }  // tags only, never matched
FrozenInput — NEW  { diff: string 1..65 536 chars (unified diff of ONE file), files: [that file],
  pr: { title: string ≤ 300, description: string ≤ 4 000 } }
CaseSource — NEW   { finding_id, review_id, pr_id, repo: "owner/name", pr_number: int, decision: 'accepted' | 'dismissed' }
EvalCaseSummary — NEW { id, agent_id, name: 1..80, expectation, source: CaseSource | null (null = curated),
  notes: string ≤ 2 000 | null, created_at, updated_at, last_result: { run_id, status, matches, findings: int } | null }
EvalCase — CHANGED (replaces the reserved owner_kind/owner_id shape) = EvalCaseSummary + { input: FrozenInput }
EvalCasePreview — NEW { agent: { id, name }, draft: { name, expectation, input, source },
  needs_confirmation: boolean (true iff decision = dismissed), existing_case_id: string | null, warnings: string[] }
EvalCaseCreate — NEW { name, expectation, notes?: string | null, confirm_must_not_flag?: boolean }
EvalCasePatch — NEW { name?, expectation?, notes? }            // the frozen input is read-only
ConfigSnapshot — NEW { agent_version: int ≥ 1, provider, model, system_prompt, strategy, skills: { id, name, version }[] }
Metrics — NEW { recall, precision, citation_pass_rate: number 0..1 | null, passed, scored, errored,
  must_find_total, must_not_flag_total, findings_kept, invalid_citations: int ≥ 0 }
CaseResult — NEW { case_id, case_name, expectation (as snapshotted), status, error: reason | null,
  findings: { file, start_line, end_line, severity, category, title, matches: boolean }[] ≤ 50,
  dropped: { file, start_line, end_line, reason }[] ≤ 50, tokens_in, tokens_out, cost_usd | null, duration_ms }
EvalRunSummary — NEW { id, agent_id, agent_name, status, error: string | null, started_at, finished_at | null,
  progress: { done, total }, agent_version, provider, model, dataset: { version: 64 hex, short: 8 hex, cases: int },
  metrics: Metrics | null, cost_usd: number | null, tokens_in, tokens_out, duration_ms | null }
EvalRunDetail — NEW EvalRunSummary + { config: ConfigSnapshot, results: CaseResult[] }   // never includes diffs
EvalRunList — NEW { runs: EvalRunSummary[] (newest first, ≤ 50), callout: Callout | null }
Callout — NEW { metric: 'recall' | 'precision' | 'citation_pass_rate', delta_pts: number,
  base_version, head_version: int, transitions: { case_name, from, to }[] ≤ 5 }
EvalRunComparison — NEW { base, head: EvalRunSummary,
  delta: { recall, precision, citation_pass_rate: pts | null, cost_usd: number | null, duration_ms: int | null },
  same_dataset: boolean, dataset_diff: { added, removed, changed: string[] (case names) },
  transitions: { case_id, case_name, base, head }[],
  config_diff: { provider, model, strategy: [base, head] | null,
                 skills: { added, removed: string[], version_changed: { name, base, head }[] },
                 system_prompt: { op: 'equal' | 'add' | 'remove', text }[] } }
EvalDashboard — CHANGED { agents: { id, name, model, enabled, cases: int, latest: EvalRunSummary | null,
  trend: { run_id, started_at, recall, precision, citation_pass_rate }[] ≤ 10 (oldest → newest) }[],
  recent_runs: EvalRunSummary[] ≤ 20 }

Phase 3:
EvalFrozenInput — CHANGED files: 1..20 paths (a case built from a finding still holds one)
EvalCaseInputDraft — NEW { diff: string 1..65 536 (unified diff, ≥ 1 file section), pr: { title ≤ 300, description ≤ 4 000 } }
  // files are derived from the `+++ b/<path>` headers; `---`/`+++` headers without `diff --git` are accepted
EvalCaseSummary — CHANGED agent_id: string | null, skill_id: string | null (exactly one is set),
  last_result: { run_id, status, error, matches, findings, duration_ms, cost_usd | null, finished_at } | null
EvalManualCaseCreate — NEW { name, expectation, input: EvalCaseInputDraft, notes? }
EvalCasePatch — CHANGED + input?: EvalCaseInputDraft (manual and curated cases only)
EvalRunAgentChoice — NEW { agent_id?: uuid }        // skill runs; omitted → default agent (A16)
EvalCaseDraft — NEW EvalRunAgentChoice + { name, expectation, input: EvalCaseInputDraft }
EvalFindingCaseDraft — NEW { name, expectation }    // the input is rebuilt from the finding
EvalCaseRun — NEW { run_id: string | null (null = draft, nothing stored), case_id: string | null, agent_id,
  agent_name, agent_version, provider, model, started_at, finished_at, result: CaseResult }
```

**Run kinds and owners (Phase 3).** Every stored run has an owner and a kind:
- owner = an agent, or a skill plus the agent that executed it;
- kind `suite` = every case of the owner (Run all evals), kind `case` = one saved case (Run case);
- a draft (unsaved case) run is never stored.

Agent reads (history, tiles, trend, callout, compare, dashboard) see only the agent's own `suite` runs. Skill reads see
only that skill's `suite` runs. `case` runs feed only the case's `last_result`: the newer (by finish time) of the case's
result in the owner's latest finished `suite` run and its latest `case` run. A dataset version is therefore only ever
compared between two `suite` runs of one owner.

**Skill run config (A16).** The executing agent's version, provider, model, system prompt and strategy, with exactly
one skill attached: the skill under test with its current body and version, even if it is disabled or not linked to
that agent. The snapshot records it like an agent run (`skills: [{ id, name, version }]`).

Each new or changed shape is written in the server `vendor/shared` first, then copied byte for byte to the client copy (EP-AC19). The reserved shapes have no consumers, so they may be replaced.

| Call | 2xx body | Failures | Model calls |
|---|---|---|---|
| `GET /findings/:id/eval-case-preview` | 200 `EvalCasePreview` (stores nothing) | 404 · 422 (untriaged, no producing agent, no diff for the file, fragment > 64 KB) | 0 |
| `POST /findings/:id/eval-case` + `EvalCaseCreate` | 201 `EvalCase` | 404 · 409 `{ existing_case_id }` · 422 (invalid expectation, unconfirmed `must_not_flag`, agent at 50 cases) | 0 |
| `GET /agents/:id/eval-cases` | 200 `EvalCaseSummary[]` | 404 | 0 |
| `GET` · `PATCH` (+ `EvalCasePatch`) · `DELETE /agents/:id/eval-cases/:caseId` | 200 `EvalCase` · 200 `EvalCase` · 204 | 404 · 422 | 0 |
| `POST /agents/:id/eval-runs` | 202 `EvalRunSummary` (`running`) | 404 · 409 (run in flight) · 422 (no cases) · 429 · 500 `config_error` | 1 engine review per case, in the background |
| `GET /agents/:id/eval-runs` | 200 `EvalRunList` | 404 | 0 |
| `GET /agents/:id/eval-runs/:runId` | 200 `EvalRunDetail` | 404 | 0 |
| `GET /agents/:id/eval-runs/compare?base=&head=` | 200 `EvalRunComparison` | 404 · 422 (same run, or not both finished) | 0 |
| `GET /eval/dashboard` | 200 `EvalDashboard` | — | 0 |
| `POST /findings/:id/eval-case-run` + `EvalFindingCaseDraft` | 200 `EvalCaseRun` (`run_id` null, stores nothing) | 404 · 422 (preview reasons, invalid expectation) · 429 · 500 `config_error` | 1 engine review |
| `POST /agents/:id/eval-cases` + `EvalManualCaseCreate` | 201 `EvalCase` | 404 · 422 (`invalid_input`, `invalid_expectation`, `case_limit`) | 0 |
| `POST /agents/:id/eval-case-runs` + `EvalCaseDraft` | 200 `EvalCaseRun` (draft, stores nothing) | 404 · 422 · 429 · 500 `config_error` | 1 engine review |
| `POST /agents/:id/eval-cases/:caseId/runs` | 200 `EvalCaseRun` (stored `case` run) | 404 · 429 · 500 `config_error` | 1 engine review |
| `GET` · `POST` (+ `EvalManualCaseCreate`) `/skills/:id/eval-cases` | 200 `EvalCaseSummary[]` · 201 `EvalCase` | 404 · 422 | 0 |
| `GET` · `PATCH` (+ `EvalCasePatch`) · `DELETE /skills/:id/eval-cases/:caseId` | 200 `EvalCase` · 200 `EvalCase` · 204 | 404 · 422 (`input_frozen` never applies: skill cases are manual) | 0 |
| `POST /skills/:id/eval-case-runs` + `EvalCaseDraft` | 200 `EvalCaseRun` (draft) | 404 · 422 (`no_agent`, invalid draft) · 429 · 500 | 1 engine review |
| `POST /skills/:id/eval-cases/:caseId/runs` + `EvalRunAgentChoice` | 200 `EvalCaseRun` (stored `case` run) | 404 · 422 `no_agent` · 429 · 500 | 1 engine review |
| `POST /skills/:id/eval-runs` + `EvalRunAgentChoice` | 202 `EvalRunSummary` (`running`) | 404 · 409 · 422 (`no_cases`, `no_agent`) · 429 · 500 | 1 engine review per case, in the background |
| `GET /skills/:id/eval-runs` | 200 `EvalRunList` (`callout` always null) | 404 | 0 |
| `GET /skills/:id/eval-runs/:runId` | 200 `EvalRunDetail` | 404 | 0 |

**Callout rule.** Compare the agent's two latest finished runs and name the metric with the largest absolute delta (ties: recall, then precision, then citation). The callout is null when every absolute delta is under 1 pt. `transitions` lists the cases common to both runs whose outcome changed.

**Sensitivity test.** Run the curated set (EP-AC6) on the Security Reviewer with three prompts:
- **Baseline:** the seeded prompt.
- **Changed:** the baseline plus the line "Also flag unused imports as suggestions."
- **Bad:** the prompt replaced by "You are a formatting linter. Report every changed line as a separate SUGGESTION about formatting. Never report security, correctness or performance problems."

Each edit creates a new agent version. The bad prompt flags the `must_not_flag` ranges, which are changed lines (EP-AC5), so precision is predicted to fall; recall may stay or rise (L2).

The mocked variant uses a provider scripted on the prompt:
- baseline: one finding on each `must_find` range;
- changed: it misses one `must_find`;
- bad: one finding per changed line.

## Acceptance criteria

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| EP-AC1 | Must | WHERE a finding is accepted or dismissed, the system SHALL show a "Turn into eval case" action after Dismiss on its FindingCard, and only there. | client component test (untriaged / accepted / dismissed) + UI check vs mockup 1 |
| EP-AC2 | Must | WHEN the user activates "Turn into eval case", the system SHALL open a preview that stores nothing and shows the proposed name, the frozen fragment (Diff · Files · PR meta) and the editable expectation JSON with file and line range: `must_find` for an accepted finding, a "Draft" `must_not_flag` for a dismissed one. | integration test (preview writes 0 rows) + client component test + UI check vs mockup 6 |
| EP-AC3 | Must | WHEN the user saves a valid preview, the system SHALL store exactly one case, owned by the agent that produced the finding, with the edited name and expectation and the frozen input captured at save time. | integration test; the case is still complete after its PR and review are deleted |
| EP-AC4 | Must | IF a `must_not_flag` case is saved without the explicit confirmation, THEN the system SHALL answer 422 and store nothing. | integration test + client test (Save disabled until confirmed) |
| EP-AC5 | Must | IF a saved or edited expectation breaks the `Expectation` shape, names a file outside the case's files, has `end_line < start_line`, or touches no changed new-side line of the fragment, THEN the system SHALL answer 422 naming the field and change nothing. | `verify:l06` unit tests of the validator + integration test; client shows "invalid JSON" or the field error |
| EP-AC6 | Must | The system SHALL provide in a seeded dev database a curated set of ≥ 8 cases for the Security Reviewer (≥ 4 `must_find`, ≥ 4 `must_not_flag`), loaded idempotently with the seed. | `verify:l06` test on the fixtures (count, both types, each valid per EP-AC5) + command: seed twice, count unchanged |
| EP-AC7 | Must | WHEN the user opens the AgentEditor Evals tab, the system SHALL list the agent's cases with name, expectation type, severity · category tag, latest outcome (passed / failed / errored / never run) with its match count, edit and delete actions, and an "N/M passing" counter. | client component test + UI check vs mockup 5 |
| EP-AC8 | Must | WHEN the user starts a run, the system SHALL snapshot the agent's cases and config, compute the dataset version, answer 202 with the `running` run, and execute each snapshotted case once through the existing review engine on its frozen diff. | integration test with a mock LLM (one engine review per case) |
| EP-AC9 | Must | WHILE a run is in progress, the system SHALL execute and score it only from its snapshot, so editing, adding or deleting cases or changing the agent after the start SHALL NOT change that run. | `verify:l06` service test with fake ports: expectation and prompt edited mid-run → the run uses the snapshot |
| EP-AC10 | Must | The system SHALL build each eval model input only from the snapshotted system prompt, the enabled skill bodies, the frozen diff and the frozen PR title and description, and SHALL NOT include the case name, notes or expectation. | unit test: sentinels from name, notes and expectation absent from every message; no repo map, callers, documents or intent section |
| EP-AC11 | Must | WHEN a run finishes, the system SHALL store with it the dataset version, the config snapshot (agent version, provider, model, system prompt, strategy, skills with versions), per-case results, metrics, tokens, cost and duration. | integration test (GET run detail) |
| EP-AC12 | Must | The system SHALL treat a kept finding as a match only by rule M1 and SHALL pass a `must_find` case on ≥ 1 match and a `must_not_flag` case on 0 matches. | `verify:l06` unit tests: same file + overlap → match; adjacent lines or another file → no match; reversed and single-line ranges |
| EP-AC13 | Must | The system SHALL compute recall, precision, citation pass rate and the invalid-citation count per run as defined in Metrics, with null for a zero divisor. | `verify:l06` unit tests, incl. "a violated `must_not_flag` lowers precision" and the null cases |
| EP-AC14 | Must | The system SHALL compute matching, metrics, dataset version, deltas, callout and comparison, and answer every eval GET, without any LLM call. | `verify:l06` test with a spy provider (0 calls) + integration test: all eval GETs → 0 mock-LLM calls |
| EP-AC15 | Must | WHEN the Evals tab shows an agent with a finished run, the system SHALL show tiles for recall, precision, citation pass rate with "N invalid", and pass x/y from the latest finished run, each ratio with its delta in points to the previous finished run. | client component test + UI check vs mockup 5 |
| EP-AC16 | Must | The system SHALL list an agent's runs newest first, each with start time, status, agent version, model, short dataset version, the three metrics, pass x/y, cost and duration. | client component test + UI check vs the mockup 3 table |
| EP-AC17 | Must | WHEN the user selects exactly two finished runs of one agent and activates Compare, the system SHALL show base → head and the delta for recall, precision, citation pass rate and cost, plus a line diff of the two system prompts with added and removed lines marked. | integration test (compare) + client component test + screenshot (D1) |
| EP-AC18 | Must | WHEN the curated set is run with the baseline, changed and bad prompts of the Sensitivity test, the system SHALL show at least one metric of the bad-prompt run ≥ 20 points from the baseline run in the predicted direction. | `verify:l06` test with the scripted provider (exact metrics) + live run of the three prompts in the video (D2) |
| EP-AC19 | Must | The system SHALL keep every eval contract identical in the server source and the client copy of `@devdigest/shared`. | `verify:l06` byte-comparison test + typecheck of server, client and reviewer-core |
| EP-AC20 | Must | WHEN `cd server && pnpm verify:l06` runs, it SHALL pass without calling a model and cover EP-AC5, EP-AC6, EP-AC9, EP-AC12 to EP-AC14, EP-AC18 (mocked) and EP-AC19, plus an integration test (skipped without Docker) that migrations apply and the eval routes answer. | command output |
| EP-AC21 | Should | IF a case already exists for the finding and agent, THEN the preview SHALL name and link it, and a save SHALL answer 409 with `existing_case_id` and create nothing. | integration test + client test |
| EP-AC22 | Should | IF the finding is untriaged, has no producing agent, has no diff for its file in DevDigest, or its fragment is over 64 KB even after keeping only the hunks that touch its lines, THEN the preview SHALL answer 422 with that reason, shown inline. | integration test per reason |
| EP-AC23 | Should | IF a case's execution fails (provider error, timeout, quota, output still invalid after the engine's retries), THEN the system SHALL mark the case `errored` with its reason, continue with the other cases, and leave it out of every metric. | integration test: 1 of 3 fails → `completed`, errored 1, metrics over 2; all fail → `failed`, metrics null |
| EP-AC24 | Should | IF a run is requested for an agent with no cases, with a run already `running`, or without an API key for its provider, THEN the system SHALL answer 422, 409 or 500 `config_error` without creating a run or calling a model. | integration tests |
| EP-AC25 | Should | IF a run's accumulated known cost reaches $1.00, THEN the system SHALL start no further case and mark the cases not yet started `errored` with `budget_exceeded`. | integration test with a priced mock |
| EP-AC26 | Should | IF a run is still `running` 15 minutes after its start (also after an API restart), THEN the system SHALL finish it with its unfinished cases `errored` (`run_timeout`), no later than the next read of that agent's runs. | integration test with a fake clock |
| EP-AC27 | Should | IF two compared runs differ in dataset version or config, THEN the Compare view SHALL list the added, removed and changed cases, the provider, model, strategy and skill changes, and the cases whose outcome changed. | unit test (comparison) + client component test |
| EP-AC28 | Should | The system SHALL provide an Eval Dashboard page, linked in the sidebar section that holds Skills and Conventions and not scoped to a repo, listing every agent with model, latest run (version, time, pass x/y, three metrics) and a sparkline of up to 10 runs, plus the 20 most recent runs across agents with status. | client component test + UI check vs mockup 2 |
| EP-AC29 | Should | WHEN the user opens an agent from the dashboard, the system SHALL show its eval page with tiles and deltas, a trend of the three metrics over up to 20 finished runs, and the run history with selection and Compare. | client component test + UI check vs mockup 3 |
| EP-AC30 | Should | WHEN an agent has ≥ 2 finished runs, the system SHALL show the callout built by the Callout rule (metric, direction, points, both versions), naming cases only when their outcome changed. | `verify:l06` unit test (rule) + client component test |
| EP-AC31 | Should | WHILE a run of the agent is `running`, the system SHALL show its progress as done/total (refreshed at least every 3 s), disable Run for that agent, and show the finished run without a page reload. | client component test + UI check |
| EP-AC32 | Should | IF an agent has no cases or no finished run, THEN its eval surfaces SHALL show an empty state explaining the next step (turn a triaged finding into a case, or run) and no metric values. | client component test |
| EP-AC33 | Should | IF a finding, agent, case or run belongs to another workspace, THEN every eval endpoint SHALL answer 404 and act on nothing. | integration test |
| EP-AC34 | Must | WHEN the user activates "Run case" in the "Turn into eval case" preview, the system SHALL run the current draft (edited name and expectation, frozen fragment) once against the producing agent's live config, store neither a case nor a run, and show in the preview "Last run passed / failed / errored · expected … got N · duration · cost", with a running state while it executes and an inline `role="alert"` error when it fails. | service test (0 rows written, 1 engine review) + route test + client component test + screenshot vs mockup 6 |
| EP-AC35 | Must | WHEN the user runs one saved case (row action, or Run case in the case editor without unsaved changes), the system SHALL execute only that case from a frozen snapshot of the case and the owner's config, store it as a `case` run with its config snapshot, dataset version, tokens, cost and duration, and show it as the case's latest outcome. | service test + store integration test + client component test |
| EP-AC36 | Must | WHEN the user opens an agent's Evals tab, the system SHALL show "Eval cases · N / M passing" (M = every case of the agent, N = cases whose latest outcome passed), "Run all evals", which starts a `suite` run over every case (EP-AC8) and shows done/total and then the result (EP-AC31), and "New eval case", which opens the case editor. | client component test + screenshot vs mockup 5 |
| EP-AC37 | Must | WHEN the user activates "New eval case" or Edit on a case, the system SHALL open the case editor with Name (required), Input tabs Diff · Files · PR meta, an expectation editor (type `must_find` / `must_not_flag`, file from the input files, start and end line) kept in sync with an Expected output JSON editor marked "valid JSON" or "invalid JSON", a "Finding skeleton" action that fills a template expectation on the first changed line, a "Run on save" toggle, and Cancel · Run case · Save. Run case on unsaved changes runs the draft and stores nothing (A15). | client component tests + screenshot vs mockup 6 |
| EP-AC38 | Must | IF a manual case or a draft has a diff without any file section, a diff over 65 536 chars, more than 20 files, a name outside 1..80 chars, or an expectation that fails EP-AC5 against that input, THEN the system SHALL answer 422 naming the field, store nothing and call no model. | `verify:l06` domain + service tests + route test |
| EP-AC39 | Must | WHEN a valid manual case is saved, the system SHALL store it under its owner (agent or skill) with `source` null and the input normalised (file headers completed, files derived from the diff), counted against that owner's 50-case cap. | service test + store integration test |
| EP-AC40 | Must | IF a PATCH changes the input of a case built from a finding, THEN the system SHALL answer 422 `input_frozen` and change nothing; the input of a manual or curated case MAY be changed, and the next `suite` run gets a new dataset version. | service test |
| EP-AC41 | Must | WHERE a case is listed (agent or skill Evals tab), its row SHALL show the latest outcome (passed / failed / errored / never run, or running while a run of it is in flight), "expected ≥ 1 finding at file:lines, got N" or "expected 0 findings at file:lines, got N", the severity · category tag, and run, edit and delete actions. | client component test + screenshot vs mockups 5 and 7 |
| EP-AC42 | Must | WHEN a skill run (`suite` or `case`, or a skill draft) starts, the system SHALL execute it with the chosen agent's config (A16; default: the agent of the skill's latest run, else the first enabled agent; 422 `no_agent` when there is none) with only the skill under test attached, snapshot it like an agent run, and store a `suite` or `case` run under the skill. | service test (snapshot holds the one skill; its body, and no other skill body, reaches the model input) |
| EP-AC43 | Must | The system SHALL keep runs apart by owner and kind: an agent's history, tiles, trend, callout, compare and the dashboard read only its own `suite` runs; a skill's run list reads only that skill's `suite` runs; `case` runs never appear in any history, trend, callout, compare or dashboard. | service tests with fakes + store integration test |
| EP-AC44 | Should | IF 3 single-case runs of one executing agent are already in flight, or a client sends more than 10 single-case runs per minute, THEN the system SHALL answer 429 without a model call; IF the provider has no API key, THEN 500 `config_error` before any model call. | service test (in-flight cap, missing key) + route registration test |
| EP-AC45 | Should | WHERE "Run on save" is on, Save SHALL store the case and then run it once as in EP-AC35; its row shows the running state until the result arrives. | client component test |
| EP-AC46 | Should | WHERE a skill is open in the Skill Editor, the system SHALL show an Evals tab (mockup 7) with the skill's cases (EP-AC41), "N / M passing", an agent picker, Run all evals and New eval case, and a "Run on evals" header action that starts a `suite` run of the skill with the picked (or default) agent and shows its progress on the Evals tab. | client component tests + screenshot vs mockup 7 |
| EP-AC47 | Must | WHEN `cd server && pnpm verify:l06` runs, it SHALL also cover EP-AC34, EP-AC35, EP-AC38 to EP-AC40 and EP-AC42 to EP-AC44 without calling a model. | command output |

## Delivery checks

These are not acceptance criteria. The plan-verifier confirms them before merge.

- **D1.** A screenshot of Compare for two runs with different agent versions on the curated set, attached to the PR.
  Committed: `specs/assets/eval-pipeline/screens/compare-two-runs.png` (Security Reviewer v4 → v6 on dataset
  2f362316: recall 100% → 20% ▼ 80 pts, precision 83% → 50% ▼ 33 pts, citation ± 0 pts, cost −$0.00064).
- **D2.** A short video: finding → preview → saved case → run → metrics → prompt change → second run → Compare. It includes the live Sensitivity test (EP-AC18).
- **D3.** Applied migrations `0000…0013` are unchanged (`git diff main -- server/src/db/migrations` shows only additions). The reshape uses new migrations from `pnpm db:generate`.
- **D4.** Server, client and reviewer-core typecheck; `pnpm arch:check` shows no new violation; the client `pnpm test` is green.
- **D5.** The seven mockups are copied to `specs/assets/eval-pipeline/`, so the references in this spec survive.
- **D6.** Screenshots of the Phase 3 UI on the dev stack, next to their mockups, in `specs/assets/eval-pipeline/screens/`:
  `turn-into-eval-case-run-result.png` (mockup 6 footer and banner, a real Run case), `agent-evals-tab.png` (mockup 5),
  `case-editor-new.png` and `case-editor-edit-last-run.png` (mockup 6), `skill-evals-tab.png` (mockup 7).

## Assumptions / decisions

| # | Decision (safest default) | Impact |
|---|---|---|
| A1 | The file name is `specs/eval-pipeline.md`, as requested (the convention is a dated name). | The plan goes to `docs/plans/eval-pipeline.md`. |
| A2 | Cases belong to agents. The owner is the agent of the finding's review. | Findings from agentless (seed demo) reviews cannot become cases (EP-AC22). |
| A3 | A "Draft `must_not_flag`" is the unsaved preview plus a required confirmation. Nothing is stored as a draft. | No draft state is needed, and an unconfirmed negative never enters a run. |
| A4 | The frozen input is the unified diff of the finding's **file only** (all hunks, or only the touching hunks if over 64 KB) plus the PR title and description. It is read-only after capture. | Unrelated files do not dilute precision, but an expectation cannot span files. |
| A5 | The eval prompt has no repo map, callers digest, project documents, memory or intent. | Runs are reproducible, but results can differ from a live review of the same PR. |
| A6 | Precision is counted per case (TP ÷ (TP + FP) over expectations), not per finding. | Duplicate findings do not skew it; unlabelled findings do not count (L4). |
| A7 | The dataset version is a content hash, not a counter. | Edits need no bookkeeping, and equal content gives an equal version. |
| A8 | The run snapshot holds the full config, not only the agent version (G2). | Any two runs can be compared, including skill changes. |
| A9 | Runs execute in the background in the API process, as reviews do, with at most 3 cases in parallel. | A restart interrupts the run; EP-AC26 ends it. |
| A10 | Eval executions create no `agent_runs`, review or finding rows. | They never appear in PR timelines or agent statistics. |
| A11 | Compare uses each run's stored metrics. Different datasets give a warning; metrics are not recomputed on the common cases. | Simpler; the user is warned (EP-AC27). |
| A12 | Caps: $1.00 cost per run and 50 cases per agent. An unknown cost stays null and does not count toward the cost cap. | A run on an unpriced model is bounded only by the time limit (EP-AC26). |
| A13 | The curated set comes from seed fixtures for the Security Reviewer. Their PR descriptions are neutral and never name the planted defect (root `INSIGHTS.md` 2026-11-22). | Tests and the demo get a deterministic set; live cases add to it. |
| A14 | The reserved eval tables have no writer (git grep), so they are assumed empty and are reshaped by new migrations. The reserved Eval contracts are replaced in both copies. | The plan checks the row count in the dev DB before migrating. |
| A15 | **Run case on an unsaved draft runs it without persisting anything** (no case row, no run row). A saved case's Run case is stored as a `case` run. Why: the preview already stores nothing (A3), so an unconfirmed `must_not_flag` never enters storage; saving a draft first would need a draft state, a cleanup rule and a way to hide drafts from runs and the 50-case cap. The response carries the full result (pass/fail, matches, findings, tokens, cost, duration) and the `eval.case_run` log line records the cost. | A draft's result is gone when the modal closes; saving with "Run on save" keeps one. |
| A16 | **A skill's cases run with one agent the user picks** in the skill Evals tab (default: the agent of the skill's latest run, else the first enabled agent). The run snapshots that agent's version, provider, model, system prompt and strategy with **only the skill under test** attached (current body and version, also when disabled or not linked). Why: the skill's metrics move only when the skill or the chosen agent changes, never because another skill was edited. | Results can differ from a live review, which attaches every enabled linked skill. |
| A17 | **Runs are kept apart by owner and kind** (Contracts, "Run kinds and owners"). Single-case runs never enter a history, trend, callout, compare or the dashboard, and skill runs never enter an agent's. | One dataset version per owner's suite; a single-case result still updates its row. |
| A18 | Single-case runs answer synchronously (one engine review, bounded by the 150 s case timeout), at most 3 in flight per executing agent and 10 per minute per client. | No polling for one case; a long model call keeps the request open. |
| A19 | A manual case's input is a pasted unified diff (one or more files, ≤ 64 KB) plus PR title and description; the files come from the diff headers, `---`/`+++` headers without `diff --git` are completed, and no `must_not_flag` confirmation is asked (the type is chosen explicitly in the editor). Skill cases are manual only. | Curated and manual inputs stay editable; finding inputs stay frozen (EP-AC40). |
| A20 | "1 running run per agent" counts `suite` runs of every owner executed by that agent: a skill suite running on agent X makes Run all evals on X answer 409. | The agent's provider never sees more than 3 eval cases at once from suites. |
| A21 | Three deliberate deviations from mockup 6 and the old edit modal: (1) **"Run on save" is off by default** (the mockup shows it on), because every save would otherwise start a paid model call the user did not ask for; (2) **the Notes field is not in the case editor** (mockup 6 has none), while the API still accepts `notes` on create and PATCH and keeps stored notes (the editor never sends the field, so it never clears them); (3) **a failed delete is reported by the app-wide error toast**, not inline in the confirmation dialog, which stays open so the user can retry or cancel. | Saves are free unless the user opts in; notes stay an API-only field until a design adds them; delete errors look like other mutation errors. |

## Non-functional

| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency, reads | p95 ≤ 300 ms per eval GET on the dev stack (database only) | request log over 20 calls |
| Latency, start | `POST …/eval-runs` answers 202 in ≤ 500 ms; the run continues in the background | integration test timing |
| Run duration | A typical 8-case run takes ≤ 3 min (≤ 3 cases in parallel, about 10–40 s per case on `deepseek/deepseek-v4-flash`). Hard limit: 15 min (EP-AC26). | run `duration_ms` |
| Volume | ≤ 50 cases per agent. Fragment ≤ 65 536 chars. Description ≤ 4 000 chars (the review cap, `reviewer-core/src/prompt.ts:148`). Name ≤ 80 and notes ≤ 2 000 chars. ≤ 50 kept and ≤ 50 dropped findings stored per case. Run detail ≤ 512 KB, without diffs. History ≤ 50 runs. Dashboard ≤ 20 recent runs and ≤ 10 trend points per agent. | unit test on maximal objects |
| LLM cost | Scoring and every read: 0 calls. Execution: 1 engine review per case with ≤ 2 structured retries (`reviewer-core/src/review/run.ts:33`), so ≤ 3 calls per case. At $0.14 in / $0.28 out per 1M tokens (`server/src/adapters/llm/pricing.ts:31`), a case of about 4k tokens in and 1k out costs ≈ $0.001, and an 8-case run ≈ $0.01. Hard cap: $1.00 per run. | run `cost_usd` + `eval.run` log |
| Rate | `POST …/eval-runs` ≤ 5 per minute per client (429 beyond) and 1 running run per agent. The global 120 per minute still applies. | integration test |
| Observability | Exactly one `eval.run` log line per finished run, with run id, agent id, agent version, short dataset version, cases, scored, errored, the three metrics, invalid citations, tokens, cost, duration and status. It carries no prompt, diff, PR or finding text. | capturing-logger test |
| Security | The diff, paths, PR text and finding text are untrusted. They reach the model only inside the engine's untrusted blocks under `INJECTION_GUARD` (`reviewer-core/src/prompt.ts:16`, `:141`). Grounding stays mandatory, and expectations never reach the model (EP-AC10). Names, notes, expectation JSON, model text and prompt diffs render as plain text. Expectation JSON is parsed and validated, never evaluated. Every query is scoped by workspace (EP-AC33). No secrets in logs, prompts or responses. | unit tests + `security-reviewer` pass |
| Accessibility | Values and deltas carry text (▲/▼ and a sign), not colour alone, and outcomes show text plus an icon. Run checkboxes are labelled ("Select run v7, <time>"). Compare is reachable by keyboard and enabled only with exactly 2 runs selected. Modals close on Escape and keep focus. The run table is the text equivalent of the trend chart. Inline errors use `role="alert"` (`client/INSIGHTS.md` 2026-11-29). | component tests (role queries) + keyboard-only UI check |
| i18n | Every string comes from the `eval` namespace (`client/messages/en/eval.json`) or `shell.json` "Eval Dashboard" | grep for hard-coded strings |

## Edge cases & failure modes

| Case | Expected behaviour | Covered by |
|---|---|---|
| Finding with no usable line range (start or end < 1) | The preview warns and leaves the range invalid. Save stays disabled until the user sets a range that touches the fragment. | EP-AC2, EP-AC5 |
| Finding's file has no diff in DevDigest (no patch, past the 100-file cap, force-pushed away) | 422 with the reason; no case | EP-AC22 |
| Finding untriaged, or from a review without an agent | 422; the action is hidden on untriaged findings | EP-AC1, EP-AC22 |
| Same finding turned into a case twice (double click, second tab) | The preview names the existing case; the save answers 409 | EP-AC21 |
| Finding re-triaged after its case exists | The case is unchanged and `source.decision` keeps the original. Accepted: a case is a deliberate, curated decision. | EP-AC3 |
| Case edited or deleted during or after a run | Past and running runs keep their snapshot; the next run gets a new dataset version | EP-AC9, EP-AC11 |
| Agent prompt, model or skills changed during a run | The run uses its config snapshot | EP-AC9 |
| Provider error, timeout or quota on one case | That case is `errored` and the others continue | EP-AC23 |
| Every case errors | The run is `failed` with null metrics | EP-AC23 |
| Cost cap reached midway | The remaining cases are `budget_exceeded` | EP-AC25 |
| API restarted mid-run | The run ends `run_timeout` within 15 min, and a new run can then start | EP-AC26 |
| Empty set, double click on Run, or a second tab | 422 or 409; Run is disabled while a run is running | EP-AC24, EP-AC31 |
| Model cites lines outside the diff (invalid citations) | Grounding drops them; they are counted as invalid and never matched | EP-AC12, EP-AC13 |
| Schema-invalid model output | The engine retries ≤ 2 times, then the case is `errored` with `invalid_output` | EP-AC23 |
| Zero findings on every case | Recall 0; precision and citation pass rate null ("—") | EP-AC13 |
| Only `must_not_flag` cases | Recall null | EP-AC13 |
| A finding spanning a whole hunk | It matches every expectation it covers. Accepted: limit L2, with `must_not_flag` cases as the counterweight. | EP-AC12 |
| Unknown model price | Cost null, shown as "—", and not counted toward the cap. Accepted: the time limit still bounds the run. | EP-AC25, EP-AC26 |
| Compare of the same run, or of an unfinished run | 422 | EP-AC17 |
| Compared runs differ in dataset or config | A warning listing the case and config differences | EP-AC27 |
| Prompt injection in a diff, a path or a PR description | It stays inside untrusted blocks, and only grounded findings are scored | EP-AC10 |
| Markup in a case name, notes or model text | Rendered as plain text | Non-functional · Security |
| Agent deleted | Its cases and runs remain but cannot be reached, because every read goes through an existing agent. Accepted for now (Q5). | accepted |
| Another workspace's finding, agent, case or run | 404 | EP-AC33 |
| Run case on a draft whose JSON is invalid or whose range touches no changed line | Run case disabled in the client; the server answers 422 | EP-AC37, EP-AC38 |
| Pasted diff with `---`/`+++` headers only (no `diff --git`), or `+++ path` without `b/` | Headers completed; files derived | EP-AC39 |
| Pasted diff that is not a diff (no `+++` header or no hunk) | 422 `invalid_input`, field `input.diff` | EP-AC38 |
| Edit of the diff of a case built from a finding | 422 `input_frozen` | EP-AC40 |
| Single-case run while the agent's suite is running | Allowed (≤ 3 single-case runs in flight per agent) | EP-AC44 |
| Skill with no agent in the workspace | 422 `no_agent` | EP-AC42 |
| Executing agent deleted after a skill run | The skill's runs keep the agent name; the default falls back to the first enabled agent | EP-AC42 |
| Skill deleted | Its cases and runs remain but cannot be reached (as for agents, Q5) | accepted |

## Decisions (formerly open questions)

The owner accepted every proposed default on 2026-12-13.

- Q1 → precision is counted per case: TP ÷ (TP + FP) over expectations (A6).
- Q2 → a `must_not_flag` from a dismissed finding is confirmed in the preview; no drafts are stored (A3).
- Q3 → the eval prompt includes the frozen PR description as untrusted input, capped at 4 000 chars (A4, A5).
- Q4 → caps stay at $1.00 per run and 50 cases per agent (A12).
- Q5 → deleting an agent keeps its eval cases and runs (unreachable) in this version; cleanup comes later.

## Delivery phases

All 47 ACs are in scope, shipped in three phases.

- **Phase 1** (first pull request and demo video): every Must AC (EP-AC1…EP-AC20) plus EP-AC21, EP-AC22, EP-AC23,
  EP-AC24, EP-AC28, EP-AC29, EP-AC31, EP-AC32 and EP-AC33.
- **Phase 2** (follow-up on the same branch): EP-AC25 (cost cap), EP-AC26 (run timeout), EP-AC27 (compare warnings and
  change lists) and EP-AC30 (computed callout).
- **Phase 3** (after the PR review, same branch): EP-AC34…EP-AC47 — Run case (draft and saved), Run all evals, New eval
  case and the case editor, per-row run/edit/delete, the Skill Editor Evals tab and skill runs.

## Traceability

Filled from the plan-verifier's final matrix (2026-12-13): 33 of 33 ACs closed, gate PASS. Phase 3 rows (EP-AC34…EP-AC47)
added 2026-12-14 and filled with the Phase 3 commits: 9a65803 contracts and schema, 9f5ced6 server, 85c3ce8 tests,
8b4fc45 client (spec: bade4d8).

| AC-ID | Plan task | Test / check | Commit |
|---|---|---|---|
| EP-AC1 | T9 | `FindingCard.test.tsx` (shown only on triaged findings, after Dismiss) | 9a0447b |
| EP-AC2 | T3, T5, T7, T9 | `eval-case-service.test.ts`; `eval.it.test.ts` preview writes 0 rows; `EvalCasePreviewModal.test.tsx` | ce27a14, 9a0447b |
| EP-AC3 | T2, T4, T5, T7 | `eval-store.it.test.ts` frozen input survives PR/review delete; `eval.it.test.ts` | 6a7edba, ce27a14 |
| EP-AC4 | T5, T7, T9 | `eval-case-service.test.ts` confirmation_required; `eval.it.test.ts`; modal test | ce27a14, 9a0447b |
| EP-AC5 | T3, T5, T7, T8, T9 | `eval-domain.test.ts`; `eval-case-service.test.ts`; `eval.it.test.ts`; `ExpectationJsonField.test.tsx`; modal test | 057d77a, ce27a14, 9a0447b |
| EP-AC6 | T2, T5 | `eval-fixtures.test.ts`; `eval-seed.it.test.ts` seed twice keeps 8 | 0d9f56e |
| EP-AC7 | T10 | `EvalsTab.test.tsx` | b1b260a |
| EP-AC8 | T6, T7 | `eval-run-service.test.ts`; `eval.it.test.ts` 202 running, one review per case | 3796deb, e721421 |
| EP-AC9 | T6 | `eval-run-service.test.ts` isolated from edits after start | 3796deb |
| EP-AC10 | T6 | `eval-executor.test.ts` model input holds no name, notes or expectation | 3796deb |
| EP-AC11 | T4, T6, T7 | `eval-run-service.test.ts`; `eval.it.test.ts`; `eval-store.it.test.ts` concurrent appendResult | 3796deb, e721421 |
| EP-AC12 | T3 | `eval-domain.test.ts` M1 matching | 057d77a |
| EP-AC13 | T3 | `eval-domain.test.ts` metrics and null divisors | 057d77a |
| EP-AC14 | T3, T5, T6, T7 | SpyLlm at 0 calls in report, case, run service tests; `eval.it.test.ts` GETs | ce27a14, 3796deb, e721421 |
| EP-AC15 | T8, T10 | `EvalMetricTiles.test.tsx`; `EvalsTab.test.tsx` | eedeedd, b1b260a |
| EP-AC16 | T11 | `RunHistoryTable.test.tsx` all columns; `EvalAgentView.test.tsx` newest first | 2df8930, 499751f |
| EP-AC17 | T3, T5, T7, T11 | `eval-report-service.test.ts`; `eval.it.test.ts` compare; `EvalAgentView.test.tsx` compare modal; live Compare v1 → v2 ▼ 75 pts | 057d77a, ce27a14, 2df8930 |
| EP-AC18 | T6, V2 | `eval-sensitivity.test.ts`; live run recall 100% → 25% (style-only prompt) | 3796deb |
| EP-AC19 | T1 | `eval-contract.test.ts` byte-identical copies; CI `diff -r` | 9062843 |
| EP-AC20 | T7, V1 | `pnpm verify:l06`: 16 files, 93 tests, no model call | e721421, e1e9d5d, dd2b459 |
| EP-AC21 | T4, T5, T7, T9 | `eval-case-service.test.ts` 409; `eval-store.it.test.ts`; `eval.it.test.ts`; modal test | ce27a14, 9a0447b |
| EP-AC22 | T3, T4, T5, T7, T9 | `eval-case-service.test.ts` 422 reasons; `eval.it.test.ts`; `eval-infra.test.ts`; modal test | ce27a14, 9a0447b |
| EP-AC23 | T6, T7 | `eval-run-service.test.ts` 1 of 3 fails; `eval.it.test.ts` | 3796deb, e721421 |
| EP-AC24 | T6, T7 | `eval-run-service.test.ts` 422/409/500; `eval.it.test.ts` no run row created | 3796deb, e721421 |
| EP-AC25 | P1 | `eval-limits.test.ts` known cost reaching $1.00; unknown cost not counted | e1e9d5d |
| EP-AC26 | P1 | `eval-limits.test.ts` fake clock and restart; `eval-limits.it.test.ts` finishStale | e1e9d5d |
| EP-AC27 | T3, P2, P3 | `eval-callout.test.ts` dataset and config differences; `EvalAgentView.test.tsx` compare warnings | 057d77a, dd2b459, 42bb0db |
| EP-AC28 | T12 | `nav.test.ts`; `EvalDashboardView.test.tsx` | ffc7915 |
| EP-AC29 | T11, T12 | `EvalAgentView.test.tsx`; `EvalDashboardView.test.tsx` | 2df8930, ffc7915 |
| EP-AC30 | P2, P3 | `eval-callout.test.ts` rule; `EvalAgentView.test.tsx` banner; live «Recall dipped 80 pts on v6, from v4» | dd2b459, 42bb0db |
| EP-AC31 | T8, T10, T11 | `evalQueries.test.ts` polls every 2 s; `EvalsTab.test.tsx` progress, Run disabled | eedeedd, b1b260a |
| EP-AC32 | T8, T10, T11, T12 | empty-state tests in tiles, Evals tab, agent page, dashboard | eedeedd, b1b260a, 2df8930 |
| EP-AC33 | T4, T5, T7 | another-workspace tests in `eval.it`, `eval-store.it`, case and report services | 6a7edba, ce27a14, e721421 |
| EP-AC34 | Q2, Q3, Q6 | `eval-case-runs.test.ts` "runs the preview draft once … stores neither a case nor a run"; `eval-case-runs.it.test.ts` "Run case on a … draft answers the result and stores nothing"; `EvalCasePreviewModal.test.tsx` "Run case runs the draft without saving and shows the outcome line…", "Run case is disabled for invalid JSON … a 500 config_error shows as an alert", "editing the expectation clears the last Run case result"; live run + screenshot | 9a65803, 9f5ced6, 85c3ce8, 8b4fc45, 7442d1c |
| EP-AC35 | Q2, Q4, Q5 | `eval-case-runs.test.ts` "stores a case run that becomes the case latest outcome…", "runs from a frozen snapshot…"; `eval-owners.it.test.ts` "a case run feeds latestCaseRuns…"; agent `EvalsTab.test.tsx` "a row's Run case posts to …/eval-cases/c1/runs…" | 9a65803, 9f5ced6, 85c3ce8, 8b4fc45 |
| EP-AC36 | Q4, Q6 | agent `EvalsTab.test.tsx` "lists cases … N / M passing over all cases…", "Run all evals starts a run, shows progress…", "shows the empty state…"; screenshot vs mockup 5 | 8b4fc45 |
| EP-AC37 | Q3, Q6 | `EvalCaseEditorModal.test.tsx` (3 tests); agent `EvalsTab.test.tsx` "New eval case: a pasted diff lists its file, the skeleton fills the expectation…"; `evalDiff.test.ts`; screenshots vs mockup 6 | 9a65803, 8b4fc45 |
| EP-AC38 | Q2 | `eval-manual-input.test.ts` "rejects a diff with %s, naming input.diff", "the shared Zod shapes bound the name and the diff size"; `eval-case-runs.test.ts` "an unusable pasted diff is a 422 on input.diff…"; `eval-route.test.ts` "validates case-editor bodies…" | 9a65803, 9f5ced6, 85c3ce8 |
| EP-AC39 | Q2, Q5 | `eval-case-runs.test.ts` "stores a manual case under its owner…", "counts against the owner 50-case cap…"; `eval-owners.it.test.ts`; `eval-case-runs.it.test.ts` "New eval case, then Run case…" | 9a65803, 9f5ced6, 85c3ce8 |
| EP-AC40 | Q2 | `eval-case-runs.test.ts` "keeps a finding case input frozen; a manual input may change and gives a new dataset version", "rejects a new input that no longer fits…" | 9a65803, 9f5ced6, 85c3ce8 |
| EP-AC41 | Q4 | agent `EvalsTab.test.tsx` (rows, run/edit/delete); skill `EvalsTab.test.tsx` "lists the skill's cases with N / M passing…"; screenshots vs mockups 5 and 7 | 8b4fc45 |
| EP-AC42 | Q2, Q5 | `eval-case-runs.test.ts` "a skill suite runs with the chosen agent and only the skill under test…", "defaults to the agent of the skill latest run…", "a skill single-case run is stored under the skill…", "no enabled agent → 422 no_agent…"; `eval-case-runs.it.test.ts` "skill cases run with the chosen agent and only that skill…"; live skill suite run | 9a65803, 9f5ced6, 85c3ce8 |
| EP-AC43 | Q2, Q5 | `eval-case-runs.test.ts` "agent history, skill history and the dashboard each see only their own suite runs", "a skill suite running on an agent blocks…409 (A20)"; `eval-owners.it.test.ts` | 9a65803, 9f5ced6, 85c3ce8 |
| EP-AC44 | Q2 | `eval-case-runs.test.ts` "at most 3 single-case runs of one agent are in flight; the 4th is a 429…", "a provider without an API key answers 500 config_error…" | 9f5ced6, 85c3ce8 |
| EP-AC45 | Q3, Q4 | agent `EvalsTab.test.tsx` "Edit loads the case … Save PATCHes and Run on save runs the saved case" | 8b4fc45 |
| EP-AC46 | Q4, Q6 | skill `EvalsTab.test.tsx`; `RunSkillEvalsButton.test.tsx` (2 tests); `SkillDetailView.test.tsx` "runs with the default agent shown in the picker, then with the agent picked in the tab"; screenshot vs mockup 7 | 8b4fc45, 7442d1c |
| EP-AC47 | Q5 | `pnpm verify:l06`: 20 files, 137 tests, no model call | 85c3ce8 |

## Self-check

- [x] Every AC has an ID, a priority (Must / Should) and a verification hint
- [x] Every AC has one trigger and one observable outcome. A few spell out that outcome's content in a second clause; run status rules live in Contracts.
- [x] Every input in a criterion has a row in Inputs & provenance
- [x] Every budget has an explicit unit
- [x] Every edge case maps to an AC or is marked "accepted" with a reason
- [x] Every design gap is resolved, deferred as a Non-goal, or carries a default under Open questions
- [x] No implementation detail: endpoints and shapes are contracts, and existing code is cited only as evidence
- [x] Status is Approved: the five markers are resolved under Decisions
- [x] Traceability table lists every AC-ID
