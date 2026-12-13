# Spec: Eval Pipeline — regression set for reviewer agents

| Field | Value |
|---|---|
| Status | Approved 2026-12-13 by the product owner: all five proposed defaults accepted; delivered in two phases (see Delivery phases). |
| Owner | Product owner (decisions relayed by the main session) |
| Date | 2026-12-13 · updated 2026-12-13 |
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

## Non-goals (Won't for now)

- An LLM judge for matching, or any score of explanation quality. That would be a separate metric.
- Skill-owned cases, the skill editor's Evals tab (mockup 7) and `evals/skills/`. Cases belong to agents only.
- A manual case editor (mockup 6): "New eval case", pasting arbitrary diffs, editing the frozen diff, "Finding skeleton", "Run case" (a single-case run) and "Run on save".
- "Run all agents" (mockup 2), "Promote v7" (mockup 4), and the agent switcher and "30 days" filter (mockup 3).
- Trend tooltips with trials, repeated trials or significance tests. No git-push gate, and no CI or merge gating on metrics.
- Automatic runs (on prompt save, after a review, on a schedule). Eval executions do not appear in PR timelines, agent statistics or cost views.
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
| Mockup 7, skill Evals tab | Out of scope. |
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
- **G10.** Run all agents, Promote, Run case, Run on save, New eval case, Learn and Reply → Non-goals.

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
```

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

## Delivery checks

These are not acceptance criteria. The plan-verifier confirms them before merge.

- **D1.** A screenshot of Compare for two runs with different agent versions on the curated set, attached to the PR.
- **D2.** A short video: finding → preview → saved case → run → metrics → prompt change → second run → Compare. It includes the live Sensitivity test (EP-AC18).
- **D3.** Applied migrations `0000…0013` are unchanged (`git diff main -- server/src/db/migrations` shows only additions). The reshape uses new migrations from `pnpm db:generate`.
- **D4.** Server, client and reviewer-core typecheck; `pnpm arch:check` shows no new violation; the client `pnpm test` is green.
- **D5.** The seven mockups are copied to `specs/assets/eval-pipeline/`, so the references in this spec survive.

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

## Decisions (formerly open questions)

The owner accepted every proposed default on 2026-12-13.

- Q1 → precision is counted per case: TP ÷ (TP + FP) over expectations (A6).
- Q2 → a `must_not_flag` from a dismissed finding is confirmed in the preview; no drafts are stored (A3).
- Q3 → the eval prompt includes the frozen PR description as untrusted input, capped at 4 000 chars (A4, A5).
- Q4 → caps stay at $1.00 per run and 50 cases per agent (A12).
- Q5 → deleting an agent keeps its eval cases and runs (unreachable) in this version; cleanup comes later.

## Delivery phases

All 33 ACs are in scope, shipped in two phases.

- **Phase 1** (first pull request and demo video): every Must AC (EP-AC1…EP-AC20) plus EP-AC21, EP-AC22, EP-AC23,
  EP-AC24, EP-AC28, EP-AC29, EP-AC31, EP-AC32 and EP-AC33.
- **Phase 2** (follow-up on the same branch): EP-AC25 (cost cap), EP-AC26 (run timeout), EP-AC27 (compare warnings and
  change lists) and EP-AC30 (computed callout).

## Traceability

Filled from the plan-verifier's final matrix (2026-12-13): 33 of 33 ACs closed, gate PASS.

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
