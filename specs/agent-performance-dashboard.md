# Spec: Agent Performance dashboard

<!-- Written by the spec-creator agent. WHAT and WHY only. Approval of this feature was delegated by the product
     owner; decisions D1–D9 were made by the implementing engineer, E1–E24 are defaults set by spec-creator under the
     same delegation. No clarification marker remains. -->

| Field | Value |
|---|---|
| Status | Approved (2026-12-27; the product owner delegated approval of this feature to the implementing engineer, who made decisions D1–D9; E1–E24 were set by spec-creator under the same delegation) |
| Owner | Implementing engineer (approval delegated by the product owner) |
| Date | 2026-12-27 |
| Packages | server · client · reviewer-core (LLM result carries the cost source) · agent-runner (optional artifact field) · shared contracts (`@devdigest/shared`: server source + client manual copy) · root `README.md` (Delivery check only). mcp-server and e2e are not touched. |
| Related | `specs/export-to-ci.md` (built the Stats tab and Agent Performance: CI-AC26–CI-AC35, decisions Q5, Q14, Q18, Q22, Q25), `docs/plans/export-to-ci.verify.md`, `client/INSIGHTS.md` (2026-12-20 pooled-triage entry). Plan to come: `docs/plans/agent-performance-dashboard.md`. Harness distribution: `PolishchukViacheslav/dev-digest-ai-marketplace` (D8). |
| AC prefix | APD |

## Requirement (quoted)

> "Додайте глобальний екран Agent Performance. Вкладка Stats конкретного агента вже має per-agent metrics; новий
> dashboard агрегує ті самі збережені дані по всіх агентах."

Tasks: (1) add Agent Performance to the Global sidebar; (2) support 1 day, 30 days and a custom range; (3) show Total
runs, Total cost, Avg accept rate and Most-active agent; (4) a table Agent, Runs, Avg cost, Avg duration, Accept rate,
Last run and View; (5) cost breakdown by agents and by models; (6) the same API and aggregation rules as the Stats tab;
(7) loading, empty and error states; (8) no model calls — the dashboard reads only stored runs and findings; (9) show the
accept-rate denominator and the number of runs in the selected period; (10) sort by accept rate only for agents with
enough decisions, or clearly mark the small sample.

Acceptance: (a) runs, cost, duration and accept rate equal the Stats tab of the same agent for the same period; (b) Total
cost equals the sum of the counted runs, and the breakdowns by agent and by model add up to the total; (c) Most-active
agent = most runs in the selected period; (d) an agent without runs and a completely empty dashboard have different,
correct states; (e) loading and error never show invented zeros; (f) reload, sorting and expanding a row never start a
review or a model call; (g) cost metrics make clear what is a DevDigest estimate and what is reconciled billing data.

Every line is mapped to criteria in **Requirement traceability**.

## Existing system (before this feature)

Evidence of current behaviour, read from the code on 2026-12-27:

- **Both screens exist.** `GET /agents/:id/stats` (Stats tab) and `GET /agent-performance` (dashboard) are served by one
  stats module (`server/src/modules/agent-stats/routes.ts:28-45`) that reads `agent_runs`, findings and traces and
  aggregates in pure domain functions (`server/src/modules/agent-stats/domain.ts`). The sidebar already lists Agent
  Performance (`client/src/vendor/ui/nav.ts:44`).
- **Periods.** Only `?days=7|30|90` is accepted (`server/src/modules/agent-stats/constants.ts:6`,
  `routes.ts:10-18`). The Stats tab always asks for 30 days (`client/src/lib/queries/agentStatsQueries.ts:21`). A period
  is N whole UTC days ending today, and the previous period is the N days before it (`domain.ts:91-97`). There is no
  upper bound, so a window that ends in the past cannot be expressed.
- **Window leaks.** On the Stats tab, "Findings by severity" always shows six Monday weeks whatever the period
  (`service.ts:93`), and "Run history" and "last run" are the newest runs of any age (`service.ts:78`, `:102`).
- **Cost provenance is lost.** A run's `cost_usd` is OpenRouter's `usage.cost` when present, else a price-book estimate,
  else null (`reviewer-core/src/llm/openrouter.ts:96-107`); the Anthropic and OpenAI adapters always estimate
  (`server/src/adapters/llm/anthropic.ts:85`, `openai.ts:84`). The LLM result carries only `costUsd`
  (`server/src/vendor/shared/adapters.ts:43-49`, `:72-80`), so billed and estimated cost cannot be told apart. A run's
  cost is the sum of its calls, null if any call is unknown (`reviewer-core/src/review/run.ts:273`). The CI runner
  calls OpenRouter without a price book (`agent-runner/src/index.ts:40`), and its artifact carries only `cost_usd`
  (`server/src/vendor/shared/contracts/eval-ci.ts:274`).
- **Totals drift.** The AVG ACCEPT RATE card's denominator is summed over the agent rows on the client
  (`client/src/app/agent-performance/_components/AgentPerformanceView/helpers.ts:9`), while the server's pooled rate
  also counts findings of deleted agents (`service.ts:161`). The "By agent" breakdown is keyed by agent name
  (`domain.ts:382-397`), so two agents with the same name merge into one slice.
- **States.** One empty state covers "no agents" and "no runs in the period" alike (`AgentPerformanceView.tsx:57-60`).
  No small-sample handling exists; rows are sorted on the server by accept rate only (`service.ts:169-172`).
- **Sync.** `POST /ci/refresh` exists (`server/src/modules/ci/routes.ts:75`); its client mutation invalidates only the
  CI queries, not the stats (`client/src/lib/queries/ciMutations.ts:79`). The top-bar "Refresh" button renders only
  when a page wires it (`client/src/vendor/ui/shell/Topbar.tsx:76`); these two screens do not.

**This spec changes these approved behaviours of `specs/export-to-ci.md`:** Q14 and CI-AC27 (Stats tab fixed at 30 days,
"TOTAL RUNS (30D)"), the CI-AC26 display format (now "78% (14/18)"), CI-AC28 (weekly bars → six parts of the window),
CI-AC29 (run history limited to the window), CI-AC30 (7 / 30 / 90 selector, server-side order) and CI-AC32 (slices per
agent id, with provenance). Everything else from that spec stays.

## Problem & goals

The studio already stores every local and CI agent run with its cost, duration and findings, and every accept or
dismiss decision on a finding. The owner of several reviewer agents needs one place that answers "which agent earns its
cost" over a period they choose, with numbers they can trust: the same numbers the agent's own Stats tab shows, totals
that add up, an accept rate that admits how few decisions it rests on, and costs that say whether they are what the
provider charged or what DevDigest estimated. Today the period is limited to 7 / 30 / 90 days (30 fixed on the Stats
tab), billed and estimated cost look the same, small samples rank like large ones, and the empty, loading and error
states do not separate "nothing yet" from "nothing in this period".

Goals (observable):
1. Agent Performance and the Stats tab answer for the same window, chosen from 1 / 7 / 30 / 90 days or a custom range,
   kept in the URL, with a caption that names it.
2. For any agent and window, the dashboard row and the Stats tab show identical figures, and the dashboard totals equal
   the sum of what they count.
3. Every cost figure says "billed" or "estimated", and runs without a cost are counted, not hidden as $0.
4. Accept rates always show their denominator, and fewer than 5 decisions is marked and ranked as a small sample.
5. Opening, reloading, sorting and expanding read stored data only; nothing starts a review or a model call.

## Non-goals

- Reconciling stored costs with the provider's billing API or invoices. "Billed" means the charge the provider reported
  at call time (OpenRouter `usage.cost`); the UI says that no reconciliation is done (D2).
- Backfilling a cost source for runs stored before this feature. They stay "estimated · source not recorded" (D2).
- Cost provenance on screens other than the two in scope (CI Runs page, PR run history, agent CI tab). Their cost
  figures are unchanged.
- Server-side sorting or pagination of the table, and per-agent filters on the dashboard.
- Time zones other than UTC for window boundaries (E3).

## Users & flows

**Actors.** The studio user (agent owner, single workspace, no roles); the CI ingest, which adds CI runs when the user
syncs.

**Flow A — dashboard.** Sidebar → Agent Performance. The window comes from the URL, else 30 days. The page shows the
caption, the summary cards, the table (sorted by accept rate, descending) and the cost breakdown. The user changes the
window, sorts, expands a row, or opens an agent's Stats tab with "View" (the window travels with it).

**Flow B — Stats tab.** Agents → an agent → Stats, or "View" from the dashboard. Same picker, caption and Sync CI; every
card and section covers the selected window.

**Flow C — Sync CI.** On either screen, "Sync CI" pulls new completed CI runs (`POST /ci/refresh`, GitHub API, no model
call), then the screen refetches its stats for the same window.

**Flow D — custom range.** Picker → Custom range → From and To (UTC calendar dates, inclusive) → Apply. Invalid input is
explained in place and never requested.

```mermaid
flowchart TD
  open(["Open Agent Performance"]) --> win["Window from the URL, else 30 days"]
  win --> req["GET /agent-performance for that window"]
  req -->|pending| load["Skeletons, no numbers"]
  req -->|failed| err["Error state with Retry"]
  req -->|200| agents{"Any agent?"}
  agents -->|no| noAgents["No agents yet"]
  agents -->|yes| runs{"Any run in the window?"}
  runs -->|no| noRuns["Empty state naming the window"]
  runs -->|yes| dash["Caption, cards, table, cost breakdown"]
  dash --> row{"Agent has runs in the window?"}
  row -->|no| rowEmpty["Row: No runs in this period, dashes"]
  row -->|yes| rowFull["Row figures with provenance"]
```

**UI states.**

| Screen | Loading | Empty | Error | Degraded / partial |
|---|---|---|---|---|
| Agent Performance | skeleton cards, table and donuts, no numbers (APD-AC23) | no agents: "No agents yet" (APD-AC26) · agents but no runs in the window: empty state naming the window + longer range (APD-AC25) · one agent without runs: row state (APD-AC14) | ErrorState + Retry, no numbers (APD-AC24) | runs without cost (APD-AC22) · mixed billed/estimated (APD-AC21) · small sample (APD-AC12) · data starts after the window start (APD-AC6) · deleted agents' runs (APD-AC9) · Sync CI failed (APD-AC29) |
| Stats tab | skeleton cards and sections (APD-AC23) | no runs of this agent in the window: empty state naming the window (APD-AC14) | ErrorState + Retry (APD-AC24) | as above, plus "small sample" under the category donut (APD-AC19) |

## Design sources & gaps found

The design image and the reference frames were supplied by the owner and are kept outside the repository.

| Source | What it shows |
|---|---|
| Design image — Agent Performance screen | Sidebar GLOBAL with "Agent Performance" active; top bar (crumb, search ⌘K, Refresh, notifications, avatar); title + subtitle; "30 days" button; cards TOTAL RUNS (30D) + sparkline, TOTAL COST (30D) + green "-$1.20", AVG ACCEPT RATE 61% + ring, MOST-ACTIVE AGENT (tile, name, "142 runs · 78% accept"); table AGENT · RUNS 30D · AVG COST · AVG DUR. · ACCEPT ↓ · LAST RUN · View with trend arrows and green/amber rates; "COST BREAKDOWN" with "By agent" and "By model" donuts and legends |
| Reference frame A — the same dashboard in a reference demo (plus a close-up frame and contact sheets 1 and 3) | Caption "30 days · Sep 11 – now", "Sync CI", "30 days"; TOTAL RUNS and TOTAL COST without a window suffix; red "↑ +$0.21"; "billed" badge and "4 runs without cost"; "0% (0/1)" + "small sample" + "based on 1 local finding"; most-active "12 runs"; header ACCEPT ↓ highlighted; rows "0% (0/1) small sample" and "—"; "billed" badge beside COST BREAKDOWN; donut centres "$0.21" |
| Reference frame B — the agent Stats tab in the demo (plus two close-up frames and contact sheets 1 and 2) | Caption "1 day · Oct 11 00:00 – now", "Sync CI", period button; TOTAL RUNS + sparkline; AVG COST / RUN "$0.01" + "billed" + "1 run without cost" and the tooltip "Not enough history to compare"; AVG DURATION; ACCEPT RATE "—" + "based on 0 local findings"; Most-used skills / Most-pulled memory with share captions, "No memory pulled in this period", "No data before Oct 11"; Findings by severity h1–h6 (1 day) or w1–w6 with "44 findings in period" and hover "H6: Oct 11 20:00 – now · in progress"; Findings by category with centre count, "count · %" legend and "small sample"; Run history with a "billed" badge in Cost and "View trace" |
| Contact sheet 2, last frames | The demo's Skill Stats tab (USED BY, PULL FREQUENCY, ACCEPT RATE, FINDINGS, "1 day" picker) — a different screen |
| Code evidence | See **Existing system** |

Gaps the design does not cover, and how each is resolved:
- Custom range has no visual design (only the closed "30 days" / "1 day" button). Resolution: picker with presets and a
  From/To form, inline validation → APD-AC2, APD-AC4.
- "(30D)" in card labels and "RUNS 30D" cannot name a custom range. Resolution: labels without a window suffix (as in
  the reference frames); the caption names the window (E1) → APD-AC6, APD-AC7, APD-AC11.
- The design shows the accept rate without a denominator; requirement 9 needs it. Resolution: "61% (36/59)" everywhere
  → APD-AC12.
- No small-sample state in the design. Resolution: marker + sort order → APD-AC12, APD-AC13.
- No distinction between billed and estimated cost in the design. Resolution: provenance on every cost figure → APD-AC20,
  APD-AC21; runs without cost → APD-AC22.
- Loading, error, "no agents", "no runs in the window" and "agent without runs" are not designed → APD-AC14, APD-AC23 to
  APD-AC26.
- Only one sort indicator (ACCEPT ↓) is designed; D4 sorts every column → APD-AC15.
- The design assumes totals add up, but the current denominator and the by-agent slices can drift (see Existing system)
  → APD-AC9, APD-AC10.
- Runs of deleted agents count in the totals but have no row → note under the table (E15) → APD-AC9.
- A 1-day window makes a daily sparkline a single point and six-week severity bars meaningless → series units and six
  parts of the window (E4, E5) → APD-AC19.
- The previous period of a window that ends now is longer than the elapsed window, which skews deltas → equal-length
  previous span (E2) → APD-AC5.
- The top-bar Refresh is designed but not wired on these screens → it refetches the stats with a GET (E17) → APD-AC28.
- "Sync CI" result and failure feedback are not designed → APD-AC29.
- "No data before <date>" appears in the frames without a rule → earliest stored run of the scope (E24) → APD-AC6.
- The Skill Stats tab in contact sheet 2 is an existing screen outside the ten requirement lines → kept as it is and
  checked for regressions (E22) → DC-6.

## Design inventory

Every visible control and element of the design image and the reference frames, mapped to a criterion or a Delivery
check. Browser chrome, bookmarks and the OS dock in the frames are not product UI.

| # | Source | Control / element | Covered by |
|---|---|---|---|
| I1 | Design | Sidebar GLOBAL "Agent Performance", Activity icon, active highlight | APD-AC1 |
| I2 | Design | Other sidebar items (workspace switcher "main · synced", Pull Requests count, Onboarding Tour, Project Context, the skills section, Memory, Multi-Agent Review, CI Runs, Settings) | DC-5 |
| I3 | Design | Top bar crumb "Agent Performance" | DC-5 |
| I4 | Design | Top bar search "Search or jump to… ⌘K" | DC-5 |
| I5 | Design | Top bar Refresh button | APD-AC28 (GET only, E17) |
| I6 | Design | Top bar notifications bell, avatar (theme toggle in the frames) | DC-5 |
| I7 | Design | Title "Agent Performance", subtitle "Which agents earn their keep — accept rate is the quality signal" | DC-6 |
| I8 | Design + frames | Period button with calendar icon ("30 days", "1 day") | APD-AC2, APD-AC3 |
| I9 | Design | TOTAL RUNS value + sparkline | APD-AC7 |
| I10 | Design | TOTAL COST value + change "-$1.20" (green) | APD-AC7, APD-AC21 |
| I11 | Design | AVG ACCEPT RATE value + ring | APD-AC7, APD-AC12 |
| I12 | Design | MOST-ACTIVE AGENT tile, name, "142 runs · 78% accept" | APD-AC7, APD-AC8 |
| I13 | Design | Table header AGENT · RUNS · AVG COST · AVG DUR. · ACCEPT ↓ · LAST RUN | APD-AC11, APD-AC15 |
| I14 | Design | Row agent colour tile + name | APD-AC11 |
| I15 | Design | Row runs, avg cost, avg duration | APD-AC11, APD-AC21 |
| I16 | Design | Row accept rate, green/amber, trend arrow up/down | APD-AC11, APD-AC12 |
| I17 | Design | Row last run (relative time) | APD-AC11 |
| I18 | Design | Row "View" | APD-AC17 |
| I19 | Design | "COST BREAKDOWN" section label with $ icon | APD-AC10 |
| I20 | Design | "By agent" donut + legend (name, amount) | APD-AC9, APD-AC10 |
| I21 | Design | "By model" donut + legend (model, amount) | APD-AC9, APD-AC10 |
| I22 | Frame A | Caption "30 days · Sep 11 – now" | APD-AC6 |
| I23 | Frame A | "Sync CI" button | APD-AC29 |
| I24 | Frame A | "billed" badge on TOTAL COST | APD-AC21 |
| I25 | Frame A | "4 runs without cost" | APD-AC22 |
| I26 | Frame A | Red "↑ +$0.21" cost change | APD-AC7 |
| I27 | Frame A | "0% (0/1)" + "small sample" on AVG ACCEPT RATE | APD-AC12 |
| I28 | Frame A | "based on 1 local finding" | APD-AC7 ("based on N studio findings", D3) |
| I29 | Frame A | MOST-ACTIVE "12 runs" with no rate when nothing is decided | APD-AC7, APD-AC12 |
| I30 | Frame A | ACCEPT ↓ header highlighted as the active sort | APD-AC13, APD-AC15 |
| I31 | Frame A | Row "0% (0/1) small sample" and row "—" | APD-AC12 |
| I32 | Frame A | "billed" badge beside COST BREAKDOWN | APD-AC21 |
| I33 | Frame A | Donut centre total "$0.21" | APD-AC9, APD-AC10 |
| I34 | Frame A | Accent-coloured "View" links | APD-AC17 |
| I35 | Frame B | Agent editor header (name, model chip, "Run on a PR…") and tabs Config · Skills · Context · Evals · Stats · CI | DC-5 (unchanged; nothing in this feature triggers "Run on a PR…", APD-AC28) |
| I36 | Frame B | Agents list cards "n runs · x% accept · $avg avg", Add, enable toggles, delete | APD-AC12 (accept display) · DC-6 (cards stay at 30 days) · DC-5 |
| I37 | Frame B | Caption "1 day · Oct 11 00:00 – now" | APD-AC6 |
| I38 | Frame B | "Sync CI" on the Stats tab | APD-AC29 |
| I39 | Frame B | Period button on the Stats tab | APD-AC2 |
| I40 | Frame B | TOTAL RUNS + sparkline (hourly in a 1-day window) | APD-AC19 |
| I41 | Frame B | AVG COST / RUN + "billed" + "1 run without cost" | APD-AC19, APD-AC21, APD-AC22 |
| I42 | Frame B | Tooltip "Not enough history to compare" | APD-AC7, APD-AC19 |
| I43 | Frame B | AVG DURATION | APD-AC19 |
| I44 | Frame B | ACCEPT RATE "—" + "based on 0 local findings" | APD-AC12, APD-AC19 |
| I45 | Frame B | Most-used skills, caption "Share of runs where the model applied the skill", bars, % | APD-AC19 |
| I46 | Frame B | Most-pulled memory, caption "Share of runs where this entry was pulled into the prompt", "No memory pulled in this period" | APD-AC19 |
| I47 | Frame B | "No data before Oct 11" | APD-AC6 |
| I48 | Frame B | Findings by severity: six bars, legend, "44 findings in period", hover "H6: Oct 11 20:00 – now · in progress" | APD-AC19 |
| I49 | Frame B | Findings by category: centre count, "count · %" legend, "small sample" | APD-AC19 |
| I50 | Frame B | Run history: Timestamp, PR, Tokens, Cost + "billed", Findings, Source, "View trace" | APD-AC19, APD-AC21 |
| I51 | Contact sheet 2 | Skill Stats tab (USED BY, PULL FREQUENCY, ACCEPT RATE, FINDINGS, agents using the skill + Open, category donut, "1 day" picker) — existing screen outside this requirement | DC-6 (regression check, E22) |

## Inputs & provenance

| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| Window parameters `days` or `from` + `to` | studio user, through the page URL | request time | untrusted: format and range validated before any query | no parameter → 30 days; invalid → 400 `invalid_window` (APD-AC5), client falls back to 30 days (APD-AC4) |
| Request time ("now", "today") | API server clock, UTC | request time | trusted | — |
| Agents (id, name, enabled) | studio user | any time | trusted; names rendered as text | no agents → APD-AC26 |
| Agent runs: agent id, source local/ci, status, ran_at, model, cost_usd, duration_ms, tokens, repo + PR | run-executor (local reviews, multi-agent included) · CI ingest (CI runs, from the validated artifact) · seed | run end / sync | trusted (CI values come from an untrusted artifact, validated at ingest) | running runs excluded; unknown cost → APD-AC22; unknown duration → left out of the average; no model → "Unknown model" (APD-AC10); agent deleted → agent id null, APD-AC9 |
| Cost source of a run (`provider` / `estimate` / none) | reviewer-core OpenRouter provider and server Anthropic/OpenAI adapters, aggregated per run (local) · runner artifact optional field (CI) | run end / sync | trusted for local; artifact value is enum-validated, forging needs repository write access (accepted, see Edge cases) | no source + known cost → "estimated · source not recorded" (APD-AC21) |
| OpenRouter `usage.cost` | OpenRouter | call time | external report of the charge; not reconciled | price-book estimate or unknown (APD-AC20) |
| DevDigest price book | server pricing table | call time | approximate list prices | unknown model → cost unknown |
| Studio findings (agent via the review, severity, category, created time) and their triage (`accepted_at`, `dismissed_at`) | reviews; studio users accepting or dismissing | review time / any time | trusted | no decided finding → "—" (APD-AC12) |
| CI findings (severity, category) | CI ingest | sync | validated artifact content; never triaged | — |
| Run traces (skill headings, memory pulled) | run-executor, CI ingest | run end / sync | trusted; memory text is display data | "No skills recorded" / "No memory pulled in this period" (APD-AC19) |
| Earliest stored run of the scope (`data_since`) | derived from agent runs | request time | trusted | no runs → null, no note (APD-AC6) |
| CI refresh outcome | `POST /ci/refresh` (GitHub API, user token) | Sync CI click | trusted channel | GitHub down or no token → degraded message or inline error (APD-AC29) |

## Contracts (shape level)

Shared shapes live in `@devdigest/shared` (server source `server/src/vendor/shared`). Every change is mirrored to the
client copy (`client/src/vendor/shared`) in the same change, then server, client, reviewer-core and agent-runner are
typechecked (Risks R1). Paths of endpoints stay as they are. No consumer outside server and client reads the stats
endpoints (mcp-server and e2e checked), so the replaced fields can be removed.

**Changed: request of `GET /agent-performance` and `GET /agents/:id/stats` — `StatsWindowQuery`.**
`{ days?: 1 | 7 | 30 | 90 } XOR { from: YYYY-MM-DD, to: YYYY-MM-DD }`; neither → `days = 30`.
Rules: `from ≤ to`; `to ≤ today (UTC)`; `to − from + 1 ≤ 366` days; dates must be real calendar dates. Anything else
(`days=14`, `days` with `from`, `from` without `to`, …) → 400 with the existing error body
`{ error: { code: "invalid_window", message: <the broken rule>, details: { param } } }`.

**New: `StatsWindow`** (echoed by both endpoints).
`{ kind: preset | custom, preset_days: 1 | 7 | 30 | 90 | null, days: int 1..366, from: YYYY-MM-DD, to: YYYY-MM-DD,
start: ISO-8601 (from 00:00 UTC), end: ISO-8601 (exclusive; the request time when ends_now, else to + 1 day 00:00 UTC),
ends_now: bool (to = today), previous_start: ISO-8601 (start − (end − start)), series_unit: hour | day | week }`.

**New: `CostSummary`.**
`{ total_usd: number ≥ 0 | null (sum of known costs; null when none), avg_usd: number ≥ 0 | null (total ÷ runs_with_cost),
billed_usd: number ≥ 0, estimated_usd: number ≥ 0 (price book + source not recorded), runs_with_cost: int,
runs_billed: int, runs_estimated: int, runs_source_unrecorded: int (⊆ runs_estimated), runs_without_cost: int,
basis: billed | estimated | mixed | none }`.
Invariants: `billed_usd + estimated_usd = total_usd` when not null; `runs_billed + runs_estimated = runs_with_cost`;
`runs_with_cost + runs_without_cost` = the runs counted. UI: `billed` → "billed"; `estimated` and `mixed` → "estimated"
(with the split when mixed); `none` → "—".

**New: `RunCostSource`** = `provider | estimate | unrecorded`, or null when the run's cost is unknown (`unrecorded` = a
known cost with no stored source).

**New: `SeverityBucket`** (six per response).
`{ start: ISO-8601, end: ISO-8601, in_progress: bool (contains now), upcoming: bool (starts after now), CRITICAL: int,
WARNING: int, SUGGESTION: int }`. The six buckets split `[start, to + 1 day 00:00 UTC)` into equal parts.

**New: `SeriesPoint`** `{ start: ISO-8601, value: int }`, one per `series_unit` bucket from the window start up to its
end (buckets after now are omitted).

**Changed: `AgentStats`** (`GET /agents/:id/stats`).
`+ window: StatsWindow`, `+ data_since: ISO-8601 | null` (the agent's earliest stored run), `+ small_sample: bool`,
`+ cost: CostSummary`, `+ runs_series: SeriesPoint[]` (replaces `runs_by_day`), `+ findings_by_bucket: 6 × SeverityBucket`
(replaces `findings_by_week`); `run_history` = the newest ≤ 20 runs **in the window**, each `+ cost_source: RunCostSource`;
`last_run_at` = the newest run in the window; `avg_cost_prev_usd` and `accept_rate_prev` use the previous span;
`window_days` kept (= `window.days`); `pending` keeps its name and means undecided; `total_cost_usd` and `avg_cost_usd`
equal `cost.total_usd` and `cost.avg_usd`.

**Changed: `AgentStatsRow`** (one table row).
`+ cost: CostSummary`, `+ small_sample: bool`; `last_run_at` = newest run in the window; `recent[]` (≤ 5, newest first,
in the window) `+ cost_source: RunCostSource`. Same field meanings as `AgentStats` for the same agent and window
(APD-AC18).

**Changed: `AgentPerformance`** (`GET /agent-performance`).
`+ window: StatsWindow`, `+ data_since: ISO-8601 | null` (workspace), `+ agent_count: int`,
`+ deleted_agent_runs: int` (included in `runs_total`), `+ runs_series: SeriesPoint[]` (replaces `runs_by_day`),
`+ totals: { accepted: int, dismissed: int, undecided: int, decided: int, accept_rate: 0..1 | null, small_sample: bool }`
(pooled over all studio findings in the window, deleted agents included; `accept_rate_avg` = `totals.accept_rate`),
`+ cost: CostSummary` (`cost_total_usd` = `cost.total_usd`, `cost_unknown_runs` = `cost.runs_without_cost`),
`cost_total_prev_usd` over the previous span;
`cost_by_agent: { agent_id: string | null (null = deleted agents), label, usd, billed_usd, estimated_usd }[]`;
`cost_by_model: { label, usd, billed_usd, estimated_usd }[]`;
`most_active_agent: { agent_id, name, runs, accepted, dismissed, accept_rate | null, small_sample } | null`;
`agents` lists every agent of the workspace (the client sorts); `comparable` and `shared_task_count` unchanged.

**Changed: LLM results** (`server/src/vendor/shared/adapters.ts`, interfaces). `CompletionResult` and
`StructuredResult` `+ costSource: provider | estimate | null`. reviewer-core's review outcome gains the run-level source
(rule in APD-AC20).

**Changed: `CiResultArtifact`** (runner output, ingest input). `outcome + cost_source?: provider | estimate | null`,
OPTIONAL; `schema_version` stays 2, so artifacts written by older runners still validate and store no source.

**Changed: `agent_runs`** table. `+ cost_source` nullable text ∈ {`provider`, `estimate`}, added by a new migration made
with `pnpm db:generate`.

**Definitions.**
- A run is any agent run that is not running, local or CI, whose start time is in `[start, end)`.
- A finding belongs to the window by the time it was produced (review created / CI run started); its triage counts as it
  stands at request time. Only studio findings can be decided (Q5).
- Decided = accepted + dismissed; accept rate = accepted ÷ decided; small sample = decided < 5.
- Averages use runs with a known value; an unknown cost or duration is never 0.

**Service communication.**

```mermaid
sequenceDiagram
  participant U as Studio user
  participant UI as Studio UI
  participant API as Studio API
  participant DB as Postgres
  participant GH as GitHub API
  U->>UI: open a screen, pick a window, reload
  UI->>API: GET stats with days, or from and to
  API->>API: resolve window and previous span in UTC
  API->>DB: read agents, runs, findings, traces of the workspace
  DB-->>API: stored rows
  API-->>UI: figures, window echo, cost provenance
  U->>UI: sort, expand a row
  Note over UI: no request
  U->>UI: Sync CI
  UI->>API: POST /ci/refresh
  API->>GH: completed workflow runs and artifacts
  API->>DB: store new CI runs with their cost source
  API-->>UI: refresh outcome
  UI->>API: GET stats for the same window
```

Failure contract per hop: an invalid window → 400, the UI never sends one (APD-AC4); a database error → 5xx, ErrorState
with Retry (APD-AC24); the stats endpoints never call the LLM or GitHub (APD-AC27); a refresh failure → inline error, the
shown figures stay (APD-AC29).

**Cost source, write path.**

```mermaid
flowchart LR
  mc["Model call of a run"] --> rep{"Provider reported the charge on every attempt?"}
  rep -->|yes| prov["call: provider"]
  rep -->|price book used| est["call: estimate"]
  rep -->|no price| unk["call: unknown"]
  prov --> agg{"Every call of the run provider?"}
  est --> agg
  agg -->|yes| runP["run: provider"]
  agg -->|any estimate| runE["run: estimate"]
  unk --> runN["run: cost unknown, no source"]
  art["CI artifact, optional cost_source"] --> ing["CI ingest"]
  runP --> col[("agent_runs.cost_source")]
  runE --> col
  ing --> col
```

## Acceptance criteria

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| APD-AC1 | P1 | The system SHALL list "Agent Performance" with the Activity icon in the GLOBAL section of the sidebar on every studio page, link it to `/agent-performance`, and mark it active (accent bar, accent icon, bold label) while that page is open with or without window parameters. | unit test: nav entry and active state for `/agent-performance?days=1` · UI check |
| APD-AC2 | P1 | WHEN the user opens the window picker on Agent Performance or on an agent's Stats tab, the system SHALL offer the same choices on both screens — "1 day", "7 days", "30 days" (the default), "90 days" and "Custom range" with labelled From and To calendar-date fields, Apply and Cancel — with the active choice checked and named on the picker button ("30 days", "Dec 1 – Dec 10"). | unit test: the same picker renders on both screens with these choices · UI check |
| APD-AC3 | P2 | WHEN the user applies a window, the system SHALL write it to the page URL (`days=<n>` for a preset, `from=<YYYY-MM-DD>&to=<YYYY-MM-DD>` for a custom range, replacing the other form), request the stats for exactly that window, and restore that window when the URL is reloaded or opened elsewhere. | unit test: URL ↔ window round trip · UI check: reload keeps a custom range |
| APD-AC4 | P2 | IF a custom range entered in the picker or read from the page URL is invalid (a date that does not parse, To before From, To after today in UTC, or longer than 366 days), THEN the system SHALL not request it: the picker names the broken rule next to the fields with Apply disabled, and an invalid URL window is replaced by the default 30 days. | unit test: each rule, picker and URL · UI check |
| APD-AC5 | P1 | The system SHALL resolve windows identically on `GET /agent-performance` and `GET /agents/:id/stats`: `days` ∈ {1, 7, 30, 90} covers that many whole UTC days ending today, `from`/`to` covers From 00:00 UTC through the end of To, a window that includes today ends at the request time, the previous period is a span of equal length immediately before the start, no parameter means 30 days, every other parameter set is answered 400 `invalid_window`, and each response echoes the resolved window. | unit test: window rules (inclusive start, exclusive end, 1 and 366 days, today, previous span) · integration test: both endpoints echo the same window; 400 for `days=14`, `days` + `from`, `from` without `to`, To < From, To > today, 367 days |
| APD-AC6 | P2 | WHEN stats for a window are shown, the system SHALL show beside the picker a caption built from the echoed window — "30 days · Nov 28 – now", "1 day · Dec 27 00:00 UTC – now" or "Dec 1 – Dec 10" — followed by "No data before <date>" when the earliest stored run of that screen's scope is later than the window start. | unit test: caption for a preset, 1 day, a past custom range, a custom range ending today, `data_since` · UI check |
| APD-AC7 | P1 | WHEN Agent Performance shows a window with runs, the system SHALL show the summary cards TOTAL RUNS (runs in the window, sparkline over the window), TOTAL COST (with its change against the previous period, green when lower and red when higher, or "Not enough history to compare" when the previous period has no known cost), AVG ACCEPT RATE (pooled over the window's decided studio findings, with the score ring and "based on <N> studio findings") and MOST-ACTIVE AGENT (colour tile, name, "<n> runs · <accept rate>"). | unit test: view with a fixture · UI check against the design image |
| APD-AC8 | P1 | The system SHALL name as most-active agent the existing agent with the most runs in the selected window, breaking ties by name A–Z, and SHALL name none when no existing agent has a run in the window. | unit test: ties; a deleted agent with more runs is never named · integration test |
| APD-AC9 | P1 | The system SHALL compute TOTAL RUNS, TOTAL COST and both cost breakdowns over one set of counted runs (every run in the window that is not running, local and CI, deleted agents included), so that TOTAL COST equals the sum of those runs' known costs, the "By agent" slices and the "By model" slices each add up to TOTAL COST, and TOTAL RUNS equals the table's Runs column plus the runs of deleted agents, which a note under the table states when there are any. | integration test: SQL sum of known costs = `cost.total_usd` = Σ `cost_by_agent` = Σ `cost_by_model` (within 1e-9 USD); `runs_total` = Σ rows + `deleted_agent_runs` · UI check: each donut centre equals the TOTAL COST card |
| APD-AC10 | P2 | WHEN Agent Performance shows a window with runs, the system SHALL show "Cost breakdown" with a "By agent" and a "By model" donut, each with the window's total cost in its centre and a legend of names and amounts — one slice per agent id (agents sharing a name stay separate) when at most seven agents have a known cost, otherwise the six largest as their own slices and one "Other (N agents)" slice with the sum of the rest (D9); one "Deleted agent" slice for runs of deleted agents and one "Unknown model" slice for runs without a recorded model, these two in grey and every other slice in its own colour — or "No cost recorded in this period" when no run has a known cost. | unit test: two agents with one name, deleted agent, unknown model, 8 and 20 agents grouped into Other with exact sums, distinct non-grey colours · UI check |
| APD-AC11 | P1 | WHEN Agent Performance shows a window with runs, the system SHALL list every agent of the workspace in a table with the columns Agent (colour tile, name, "disabled" badge when disabled), Runs, Avg cost, Avg duration, Accept rate (with its denominator and a trend arrow against the previous period), Last run (relative time of the agent's newest run in the window, full date on hover) and View. | unit test · UI check against the design image |
| APD-AC12 | P1 | The system SHALL display every accept rate — on both screens and on the agent cards — as "<x>% (<accepted>/<decided>)", where decided = accepted + dismissed studio findings, green at ≥ 60% and amber below, or "—" when nothing is decided, and SHALL add the marker "small sample" when fewer than 5 findings are decided. | unit test: shared display at 0, 4 and 5 decided · integration test: `small_sample` false at 5, true at 4 |
| APD-AC13 | P1 | WHEN the table is sorted by Accept rate in either direction, the system SHALL order rows with at least 5 decided findings first (by rate), then small-sample rows (by rate), then rows with no decided finding, then agents without runs in the window. | unit test: sort order in both directions, with ties |
| APD-AC14 | P1 | WHILE an agent has no runs in the selected window, the system SHALL show its table row with "No runs in this period" and "—" in every figure column (never "$0.00" or "0%"), and its Stats tab as an empty state that names the window and suggests a longer range. | unit test: row and Stats tab · UI check |
| APD-AC15 | P2 | WHEN the user activates a column header (Agent, Runs, Avg cost, Avg duration, Accept rate, Last run), the system SHALL sort the table in the browser by that column, reverse the direction on a repeated activation, mark the column with an arrow and `aria-sort`, keep the sort in the page URL, place unknown values after known ones and agents without runs last in both directions, and start from Accept rate descending. | unit test · UI check by keyboard |
| APD-AC16 | P2 | WHEN the user clicks or presses Enter on an agent row, the system SHALL toggle a detail line with the agent's last 5 runs in the window (duration sparkline, "last 5 runs · avg <s>s · <cost>" with its provenance) and its local and CI run counts, without sending a request. | unit test: fetch spy sees no call · UI check (mouse and keyboard) |
| APD-AC17 | P2 | WHEN the user activates "View" on a row, the system SHALL open that agent's Stats tab with the same window in the URL. | unit test: the link carries `days` or `from`/`to` · UI check |
| APD-AC18 | P1 | For the same agent and window, the system SHALL show identical runs (local and CI), avg cost with its provenance, avg duration, accept rate with its denominator and last run on the agent's Agent Performance row and on its Stats tab, computed by one set of aggregation rules over the same stored runs and findings. | integration test: for every seeded agent × {1, 7, 30, 90 days, a past custom range, a custom range ending today}, the `/agent-performance` row equals `/agents/:id/stats` field by field · UI check: one agent, one window, both screens |
| APD-AC19 | P2 | WHEN an agent's Stats tab shows a window with runs, the system SHALL compute every card and section for that window: TOTAL RUNS with its local/CI split and sparkline, AVG COST / RUN with its change against the previous period (or "Not enough history to compare"), AVG DURATION, ACCEPT RATE with "based on <N> studio findings", "Most-used skills" and "Most-pulled memory" with their share captions, "Findings by severity" as six equal consecutive parts of the window with "<n> findings in period" (the part containing now marked "in progress", hover naming the part's range and counts), "Findings by category" with count and share per category, the total in the centre and "small sample" under 5 findings, and "Run history" with the 20 newest runs of the window. | integration test: a past custom range leaves out later runs, findings, skills and memory · unit test · UI check |
| APD-AC20 | P1 | WHEN the system stores the cost of a local or CI run, it SHALL store its cost source with it: `provider` when every model call of the run, retries included, reported the amount charged, `estimate` when any part came from the DevDigest price book, and no source when the cost is unknown or the CI artifact does not carry the optional cost source. | unit test: reviewer-core OpenRouter (every attempt reported, one attempt without `usage.cost`, price book only), server Anthropic and OpenAI adapters (estimate), runner artifact · integration test: a local run and a CI ingest store the source; an artifact without the field stores none |
| APD-AC21 | P1 | The system SHALL mark the provenance of every cost figure on both screens (TOTAL COST, AVG COST / RUN, the Avg cost column, the row detail, the cost breakdown and its slices, each Run history cost): "billed" when all of its counted cost was reported by the provider, otherwise "estimated" with the billed and estimated amounts on the summary cards and the breakdown, counting runs stored before cost sources were recorded as estimated "source not recorded", with an explanation on hover and focus that "billed" is the charge the provider reported at call time and that DevDigest does not reconcile it with provider invoices. | unit test: all-billed, mixed, all-estimated and source-not-recorded fixtures · integration test: `CostSummary` invariants · UI check |
| APD-AC22 | P2 | IF some runs in the window have no known cost, THEN the system SHALL leave them out of every cost total and average and show "<n> runs without cost" on the cost card and in the cost breakdown, showing "—" (never "$0.00") wherever no run has a known cost. | unit test · integration test: `runs_without_cost` |
| APD-AC23 | P1 | WHILE the stats for the selected window are loading (first load, a changed window or Retry), the system SHALL show skeleton placeholders in place of the cards, table, breakdown and charts and SHALL show no number, including any figure of the previously shown window. | unit test: pending request → no figure in the content area, also after a window change · UI check on a throttled network |
| APD-AC24 | P1 | IF the stats request fails, THEN the system SHALL show an error state with the reason and a "Retry" action in place of every figure, keep the picker and "Sync CI" usable, and show no number. | unit test: 500 → error state, no figure; Retry sends one GET · UI check with the API stopped |
| APD-AC25 | P1 | WHILE the workspace has agents but none has a run in the selected window, the system SHALL show on Agent Performance an empty state that names the window (for example "No runs in 1 day · Dec 27 00:00 UTC – now") and suggests a longer range with one action ("Show 90 days", or "Custom range" when the window already spans 90 days or more), and SHALL show no summary card, table or breakdown. | unit test · UI check |
| APD-AC26 | P2 | WHILE the workspace has no agent, the system SHALL show on Agent Performance the empty state "No agents yet" with a link to create an agent, instead of the dashboard. | unit test · UI check on an empty database |
| APD-AC27 | P1 | WHEN either stats endpoint answers, the system SHALL have read only stored agents, runs, findings and traces, with no model call, GitHub call or other outbound request. | integration test: LLM and GitHub doubles that throw on any call; both endpoints answer 200 for every preset and a custom range |
| APD-AC28 | P1 | WHEN the user loads or reloads either screen, changes the window, clicks "Retry" or the top-bar "Refresh", sorts the table or expands a row, the client SHALL send only GET requests (none at all for sorting and expanding), so that no review and no model call can start. | unit test: fetch spy records method and path per interaction · UI check: the browser network panel shows no non-GET request |
| APD-AC29 | P2 | WHEN the user clicks "Sync CI" on Agent Performance or on a Stats tab, the system SHALL send one `POST /ci/refresh` while the button shows a busy state and ignores further clicks, then refetch the stats for the current window and show the outcome (new CI runs and skipped runs per reason, or the degraded message), and on failure SHALL show the error inline and keep the shown figures. | unit test: one POST then one GET; a failure keeps the data · UI check |

Count: 29 criteria (18 P1, 11 P2).

## Non-functional

| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency, API | `GET /agent-performance` p95 ≤ 800 ms with ≤ 20 agents and ≤ 20,000 runs in the window plus its previous span (366-day window included). `GET /agents/:id/stats` p95 ≤ 500 ms with ≤ 5,000 runs of the agent in the window plus its previous span | command: `curl -w '%{time_total}'` × 20 per endpoint on a seeded database |
| Latency, UI | Sorting or expanding ≤ 100 ms to the next frame with ≤ 50 agents; a window change shows skeletons within 100 ms | UI check with the browser performance panel |
| Requests | Page load: 1 stats GET (plus the shell's own GETs). Window change, Retry, top-bar Refresh: 1 stats GET each. Sort, expand: 0. Sync CI: 1 POST + 1 stats GET. No polling. Client cache considers stats fresh for ≤ 60 s (existing) | unit test: fetch spy (APD-AC28) |
| Payload / volume | `AgentPerformance` ≤ 64 KB for 20 agents. Series ≤ 90 points (hour: ≤ 48, day: ≤ 90, week: ≤ 53). Run history ≤ 20 rows; row detail ≤ 5 runs; severity buckets = 6 | command: response sizes on the seeded database |
| LLM cost | 0 model calls, 0 tokens, $0.00 for every load, reload, window change, sort, expand and Sync CI | integration test (APD-AC27) · unit test (APD-AC28) |
| GitHub calls | 0 from the stats endpoints. Sync CI stays within the CI refresh budget of `specs/export-to-ci.md` (≤ 1 run listing per GitHub Actions installation + 2 calls per new run) | integration test (APD-AC27) |
| Security | Window parameters validated by format and range before any query; every read scoped to the caller's workspace (another workspace's agent id → 404); agent names, model ids and every label from stored data rendered as plain text; the artifact's `cost_source` accepted only as one of its enum values; no secret in any response or log | integration test: cross-workspace agent → 404; agent name with markup renders as text |
| Accessibility | Picker, date fields, Apply/Cancel, column headers (buttons with `aria-sort`), row toggles (`aria-expanded`), "View", "Sync CI", "Retry" reachable by keyboard with visible focus; Escape closes the picker and returns focus; badges carry text ("billed", "estimated", "small sample"), colour is never the only signal; sparklines, donuts and bars have a text equivalent; labelled skeletons use `role="status"` | UI check by keyboard · `pnpm lint` (Biome a11y) |
| i18n | Every new string in `client/messages/en/agentPerformance.json`; no braces or angle-bracket words in plain message text; dates in captions formatted from UTC by one formatter | unit test · grep test output for `IntlError` |
| Observability | One log line per stats request `{ endpoint, window_kind, days, agents, runs, duration_ms }`, no agent names or costs | log line |

## Edge cases & failure modes

| Case | Expected behaviour | Covered by |
|---|---|---|
| Workspace has no agent | "No agents yet" with a link to create one | APD-AC26 |
| Agents exist, no run in the window | Empty state naming the window, one action for a longer range | APD-AC25 |
| Some agents have no run in the window | Their rows read "No runs in this period", dashes, sorted last | APD-AC14, APD-AC15 |
| Agent deleted | Its runs stay in the totals, form the "Deleted agent" slice and the note under the table; never most-active | APD-AC8, APD-AC9, APD-AC10 |
| Disabled agent | Listed with the "disabled" badge; counted like any agent | APD-AC11 |
| Two agents with the same name | Separate rows and separate slices | APD-AC10 |
| More than seven agents with a known cost | Six largest slices plus "Other (N agents)"; every row stays in the table | APD-AC10, D9 |
| No run in the window has a known cost | TOTAL COST and averages "—", "No cost recorded in this period", "<n> runs without cost" | APD-AC22, APD-AC10 |
| Billed and estimated runs mixed | "estimated" with the billed / estimated split | APD-AC21 |
| Runs stored before cost sources were recorded | Counted as estimated, "source not recorded" | APD-AC21 |
| One call of a run billed, another estimated; or a retry attempt without `usage.cost` | The run is `estimate` | APD-AC20 |
| A model priced at $0 (provider reports 0) | Known cost $0.00 with its source; a $0 slice is not drawn, sums still hold | APD-AC9 · accepted: a zero slice has no area |
| CI artifact from an older runner (no `cost_source`) | Ingested; the run stores no source and shows "source not recorded"; a re-export ships a runner that writes it | APD-AC20 · DC-11 |
| CI artifact with an unknown `cost_source` value | Rejected like any artifact that fails the schema, counted in the Sync CI outcome | APD-AC20, APD-AC29 |
| A same-repository PR author forges `cost_source: provider` in an artifact | Stored as billed | accepted: repository write access is already trusted (`specs/export-to-ci.md` Edge cases) |
| Custom range: unparseable date, To < From, To after today (UTC), more than 366 days | Not requested; the rule is named; an invalid URL falls back to 30 days | APD-AC4 |
| API receives `days=14`, `days` with `from`, or `from` without `to` | 400 `invalid_window` | APD-AC5 |
| Window starts before the first stored run | "No data before <date>" in the caption | APD-AC6 |
| Window lies entirely before the first stored run | Empty state naming the window (no runs) | APD-AC25, APD-AC14 |
| Window ends now: today is partial | Previous span has the same elapsed length, so deltas compare like with like | APD-AC5 |
| Previous span has no known cost | "Not enough history to compare" instead of a change | APD-AC7, APD-AC19 |
| A run starts exactly at a boundary | Start inclusive, end exclusive | APD-AC5 |
| Running runs | Not counted until they end | Contracts (Definitions) |
| User's local day differs from the UTC day | Windows are UTC; the caption says so for 1 day and the picker rejects "after today (UTC)" with that wording | APD-AC4, APD-AC6 · E3 |
| Exactly 5 decided findings | Not a small sample | APD-AC12 |
| Findings exist but none is decided | Accept rate "—", "based on 0 studio findings" | APD-AC12, APD-AC7 |
| All runs of an agent failed (no duration, no cost) | Runs counted; Avg cost and Avg duration "—" | APD-AC11, APD-AC22 |
| Window changed while a request is in flight | Only the latest window's response is shown; skeletons until it arrives | APD-AC23 |
| API down or database error | Error state with Retry, no numbers | APD-AC24 |
| Sync CI with no CI installation | Outcome "0 new CI runs" | APD-AC29 |
| Sync CI while GitHub is down or the token is missing | Degraded message or inline error; figures stay | APD-AC29 |
| Sync CI double-clicked | One request; the button ignores clicks while busy | APD-AC29 |
| A finding is accepted on another page while the dashboard is open | Shown after ≤ 60 s staleness on the next fetch, or at once after reload, window change or Retry | accepted: stats are aggregates, no live push (NFR Requests) |
| Sum of individually rounded legend amounts differs from the rounded total by a cent | The API values add up exactly; the donut centre always equals the TOTAL COST card | APD-AC9 · accepted: per-slice display rounding |
| Agent name or model id contains markup or is very long | Plain text, truncated with the full value on hover | NFR Security |
| Agent of another workspace requested | 404 | NFR Security |

## Risks & dependencies

- **R1 Shared contract change.** `@devdigest/shared` changes (`AgentStats`, `AgentStatsRow`, `AgentPerformance`, new
  shapes, LLM result interfaces, `CiResultArtifact`). The client copy is a manual copy that has drifted; reviewer-core and
  agent-runner compile `vendor/shared` as source. Mirror in the same change; typecheck server, client, reviewer-core and
  agent-runner; run the server unit tests (server tests are outside its tsconfig) and agent-runner's vitest and build
  (`INSIGHTS.md` 2026-12-06 and 2026-12-20 entries).
- **R2 LLM port.** The cost source must come from every provider: reviewer-core's OpenRouter provider, the server's
  Anthropic and OpenAI adapters, the adapter mocks and the runner's test doubles.
- **R3 Migration.** One nullable column via `pnpm db:generate` (needs a TTY; see `server/INSIGHTS.md` 2026-12-20).
  Numbers are per branch: if another branch merges a migration first, delete this one and regenerate. Applied migrations
  are never edited.
- **R4 Runner bundle.** Repositories exported earlier run the old runner until "Update CI config"; their CI runs keep
  "source not recorded". The optional artifact field keeps old and new runners compatible. agent-runner's `dist/` must be
  rebuilt before an export ships the new field.
- **R5 Changed Stats tab semantics.** Weekly bars become six parts of the window; run history and last run follow the
  window; the default stays 30 days. Tests written for CI-AC27–CI-AC30 change with them.
- **R6 Previous-period rule.** Deltas for windows that end now will differ from today's numbers (equal elapsed span, E2).
- **R7 Volume.** A 366-day window plus its previous span reads up to 732 days of runs per request; the latency budget in
  Non-functional applies.
- **R8 Accept-rate display.** The agent cards use the shared display, so their text changes too (E21).

## Delivery checks

Process items. They are not EARS criteria; the plan-verifier checks them as a list.

| # | Check |
|---|---|
| DC-1 | This spec is written by spec-creator and holds the requirement, design inventory, contracts, budgets, edge cases and decisions; Approved under the owner's delegation (header). |
| DC-2 | The root `README.md` gets a short "Harness distribution" note pointing to the plugin marketplace repository `PolishchukViacheslav/dev-digest-ai-marketplace`, where the spec-driven workflow agents are published as Claude Code plugins (D8). |
| DC-3 | The migration is generated with `pnpm db:generate`, adds only the nullable `agent_runs.cost_source`, its SQL is reviewed, and no applied migration or snapshot is edited. |
| DC-4 | Package checks pass: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` and `pnpm exec vitest run .it.test` on a separate database; `cd client && pnpm typecheck && pnpm lint && pnpm test` (stderr free of `IntlError`); `cd reviewer-core && npm run typecheck && npm test`; `cd agent-runner && npm run typecheck && npx vitest run && pnpm build`. |
| DC-5 | The existing chrome is unchanged on both screens: other sidebar items and the workspace switcher, crumb, search ⌘K, theme toggle, notifications, avatar, the agent editor header ("Run on a PR…" included), its tabs and the agents list (design inventory I2–I4, I6, I35, I36). |
| DC-6 | Existing behaviours stay for the selected window: header title and subtitle (CI-AC30), the comparability caveat (CI-AC33), the "disabled" badge, agent cards fixed at 30 days (CI-AC35, with the APD-AC12 format), and the Skill Stats tab unchanged (I51). |
| DC-7 | Visual check with screenshots of both screens against the design image and the reference frames: 30 days, 1 day, a custom range, small sample, billed / mixed / estimated / source not recorded, runs without cost, no agents, no runs in the window, an agent without runs, loading and error. |
| DC-8 | The plan comes from implementation-planner (`docs/plans/agent-performance-dashboard.md`); the plan-verifier closes every APD criterion with evidence, and the Traceability table below is filled from its matrix. |
| DC-9 | No training-programme vocabulary or milestone codes (the owner's word list) in names, commits, PR, spec, plan or code. |
| DC-10 | Everything is verified locally first; the branch is pushed once and one pull request is opened (PR pushes spend model credit in CI). |
| DC-11 | agent-runner's README notes that repositories exported before this change report "source not recorded" until "Update CI config" ships the new runner. |

## Decisions

**Made by the implementing engineer (D1–D9, owner's delegation).**

- **D1 Periods.** Presets 1 day, 7 days, 30 days (default), 90 days, plus a custom range (from/to calendar dates,
  inclusive, UTC; to ≥ from; to ≤ today; length ≤ 366 days). Both endpoints accept the same window (`?days=` preset or
  `?from=&to=`), both screens use the same picker and keep the window in the URL so a reload or a shared link restores
  it; the Stats tab stops being fixed at 30 days. The response echoes the resolved window (start, end, length in days,
  preset or custom) and the UI shows a caption like "30 days · Nov 27 – now" / "Dec 1 – Dec 10". The previous period for
  deltas is the same length immediately before the window.
- **D2 Cost provenance.** Each run records where its cost came from — `provider` (the provider reported the charged
  amount, e.g. OpenRouter `usage.cost`: "billed") or `estimate` (DevDigest price book) — in a new nullable
  `agent_runs.cost_source` column (new migration via `pnpm db:generate`; applied migrations untouched). Rows written
  before the change have no source and count as estimates "source not recorded". CI runs carry it from the runner
  artifact through a new optional artifact field (backward compatible; older artifacts → no source). Every cost figure on
  both screens shows its provenance: a "billed" badge when all counted cost is provider-reported, otherwise "estimated"
  with the billed/estimated split; plus "N runs without cost" when some runs have no cost (excluded from averages and
  totals, and the UI says so). Reconciliation against the provider's billing API is out of scope and stated as such.
- **D3 Small samples.** A row with fewer than 5 decided findings (accepted + dismissed) is a small sample: its accept
  rate shows the denominator and a "small sample" marker; when sorting by accept rate (either direction) small-sample
  rows and rows without decisions sort after rows with enough decisions. Accept rate everywhere reads "78% (14/18)" or
  "—" when nothing is decided; the summary card says "based on N studio findings".
- **D4 Table.** Client-side sorting by every numeric column, Agent name and Last run, default Accept rate descending;
  agents with no runs in the window stay listed ("No runs in this period", dashes, not $0.00 or 0%) and sort last; the
  row expansion (last 5 runs, local/CI counts) stays; View opens the agent's Stats tab with the same window.
- **D5 Empty states.** (i) no agents at all; (ii) agents exist but no runs in the window → dashboard empty state naming
  the window with a hint to pick a longer range; (iii) some agents without runs → the per-row state from D4. Loading =
  skeletons (no numbers); error = error state with Retry (no numbers).
- **D6 Sync CI.** A "Sync CI" button on both screens calls the existing `POST /ci/refresh` (fetches CI artifacts, no model
  call) and then refetches; it is the only action besides navigation that sends a non-GET request. Reload, sort and
  expand send only the GET stats request (verified by tests).
- **D7 No new aggregation paths.** The dashboard rows and the Stats tab use the same domain rules over the same window; a
  test compares `GET /agent-performance` row values with `GET /agents/:id/stats` for every agent and several windows.
- **D8 Harness distribution.** The README gets a short "Harness distribution" note pointing to
  `PolishchukViacheslav/dev-digest-ai-marketplace` (Delivery check DC-2, not a criterion).
- **D9 Many agents in "By agent".** Added after review (the first version gave each of 20 agents its own slice, so
  colours repeated and slices looked like the grey deleted-agent slice). The donut has seven distinct non-grey colours;
  with more than seven costed agents it shows the six largest and "Other (N agents)", whose billed and estimated parts
  are the sums of its agents, so the slices still add up to TOTAL COST. An agent slice uses the agent's tile colour when
  that colour is free in the donut. Grey means "unnamed" only (deleted agent, unknown model).

**Defaults set by spec-creator under the same delegation (E1–E24).** Each settles a gap the brief left open; the
implementing engineer may override any of them by updating this spec.

- **E1** Card labels and the Runs column carry no window suffix ("TOTAL RUNS", "Runs"); the caption names the window.
- **E2** "Same length" (D1) is the window's actual span: for a window that ends now, the elapsed span `start … now`, so
  the previous span ends at the window start and is just as long. Partial today is never compared with a full day.
- **E3** Window boundaries are UTC calendar days, like the existing buckets. "Today" is the UTC date. The 1-day caption
  reads "00:00 UTC", and the picker's rule text says "after today (UTC)".
- **E4** Series unit by window length: ≤ 2 days → hours, 3–90 days → days, 91–366 days → UTC Monday weeks; buckets after
  now are omitted.
- **E5** "Findings by severity" splits the nominal window (to the end of To) into six equal parts; the part containing
  now is "in progress", later parts are empty "upcoming" bars. This replaces the six Monday weeks.
- **E6** "Last run" and "Run history" follow the window (newest run in the window; newest 20 runs in the window).
- **E7** A finding belongs to the window by when it was produced; its accepted / dismissed state counts as it stands at
  request time.
- **E8** AVG ACCEPT RATE is pooled (accepted ÷ decided over all studio findings in the window, deleted agents included),
  not a mean of per-agent rates; "based on N studio findings" uses N = decided; the undecided count appears in the
  card's hover/accessible text.
- **E9** A run is `provider` only when every model call, including retries, reported its charge; any price-book part
  makes it `estimate`; an unknown part keeps the existing rule (whole run cost unknown).
- **E10** The artifact field is optional and `schema_version` stays 2; an unknown enum value fails validation like any
  invalid field.
- **E11** Compact provenance in table cells, row detail and Run history ("billed" / "est."); full badge and billed /
  estimated split on summary cards and the breakdown; slices carry their own split, and a slice with any estimated cost
  is marked "est." in the legend.
- **E12** A cost change is shown only when the previous span has at least one run with a known cost; otherwise "Not
  enough history to compare".
- **E13** The accept-rate trend arrow is hidden when either period is a small sample or has no decided finding.
- **E14** Sort state lives in the URL with the window (`sort`, `dir`). Ties: more decided findings first, then more runs,
  then name A–Z. Unknown values sort after known ones; agents without runs last, in both directions.
- **E15** Runs of deleted agents count in TOTAL RUNS and TOTAL COST, form the "Deleted agent" slice, and a note under the
  table reads "Includes <n> runs of deleted agents".
- **E16** "By agent" slices are keyed by agent id, labelled by the current name.
- **E17** The top-bar "Refresh" is shown on both screens and refetches the current window with a GET.
- **E18** "Sync CI" is always shown; with no CI installation its outcome is "0 new CI runs".
- **E19** A window change shows skeletons until the new window answers; figures of the old window are never shown under
  the new caption.
- **E20** The "small sample" note under the Findings by category donut uses the same threshold: fewer than 5 findings.
- **E21** The agent cards use the same accept-rate display (D3 "everywhere") and stay fixed at 30 days.
- **E22** The Skill Stats tab is not changed by this feature; DC-6 checks it still works.
- **E23** The empty state for "no runs in the window" offers one action, "Show 90 days"; when the window already spans
  90 days or more it offers "Custom range" instead.
- **E24** "No data before <date>" uses the earliest stored run of the screen's scope (workspace on Agent Performance, the
  agent on its Stats tab), shown only when that run is later than the window start.

## Open questions

None. Every gap found was settled by a decision above (D1–D9 by the implementing engineer, E1–E24 by spec-creator under
the delegated approval).

## Requirement traceability

| Requirement line | Criteria |
|---|---|
| 1 Agent Performance in the Global sidebar | APD-AC1 |
| 2 1 day, 30 days and custom range | APD-AC2, APD-AC3, APD-AC4, APD-AC5, APD-AC6 |
| 3 Total runs, Total cost, Avg accept rate, Most-active agent | APD-AC7, APD-AC8 |
| 4 Table Agent, Runs, Avg cost, Avg duration, Accept rate, Last run, View | APD-AC11, APD-AC14, APD-AC16, APD-AC17 |
| 5 Cost breakdown by agents and by models | APD-AC9, APD-AC10 |
| 6 Same API and aggregation rules as the Stats tab | APD-AC5, APD-AC18, APD-AC19 |
| 7 Loading, empty and error states | APD-AC14, APD-AC23, APD-AC24, APD-AC25, APD-AC26 |
| 8 No model calls; stored runs and findings only | APD-AC27, APD-AC28 |
| 9 Accept-rate denominator and runs in the period | APD-AC7, APD-AC11, APD-AC12 |
| 10 Accept-rate sorting only with enough decisions, or mark the small sample | APD-AC12, APD-AC13, APD-AC15 |
| (a) Row equals the Stats tab for the same period | APD-AC18 |
| (b) Total cost = sum of counted runs; breakdowns add up | APD-AC9 |
| (c) Most-active = most runs in the period | APD-AC8 |
| (d) Agent without runs vs empty dashboard | APD-AC14, APD-AC25, APD-AC26 |
| (e) No invented zeros while loading or on error | APD-AC23, APD-AC24, APD-AC22, APD-AC14 |
| (f) Reload, sort, expand never start a review or model call | APD-AC28, APD-AC16 |
| (g) Estimate vs billing data is clear | APD-AC20, APD-AC21, APD-AC22 |
| D1 | APD-AC2 to APD-AC6, APD-AC17, APD-AC19 |
| D2 | APD-AC20, APD-AC21, APD-AC22 · DC-3 |
| D3 | APD-AC7, APD-AC12, APD-AC13 |
| D4 | APD-AC11, APD-AC14, APD-AC15, APD-AC16, APD-AC17 |
| D5 | APD-AC14, APD-AC23 to APD-AC26 |
| D6 | APD-AC28, APD-AC29 |
| D7 | APD-AC18 |
| D8 | DC-2 |
| D9 | APD-AC10 |

## Traceability

Filled from the plan-verifier's matrix (`docs/plans/agent-performance-dashboard.verify.md`).

| AC-ID | Plan task | Test / check | Commit |
|---|---|---|---|
| APD-AC1 | T5 | `Sidebar.test.tsx` › Agent Performance listed in GLOBAL, active with window params | e6bc050 |
| APD-AC2 | T5, T7, T8 | `StatsWindowPicker.test.tsx`; `AgentPerformanceView.test.tsx` custom range; `StatsTab.test.tsx` shared picker; screen `dashboard-picker-custom.png` | e6bc050, c54f25c, b87ed60 |
| APD-AC3 | T5 | `statsWindow.test.ts` URL round trip; `useStatsWindowParam.test.tsx` | e6bc050 |
| APD-AC4 | T5 | `statsWindow.test.ts` rules + invalid URL → 30 days; `StatsWindowPicker.test.tsx` inline rule | e6bc050 |
| APD-AC5 | T4, T9 | `agent-stats-window.test.ts`; `agent-stats-route.test.ts`; `agent-stats-routes.it.test.ts` echo + 400s | 1d72415, 11c8954 |
| APD-AC6 | T4, T5, T8 | `statsWindow.test.ts` captions; `StatsWindowCaption.test.tsx` No data before | e6bc050, 1d72415 |
| APD-AC7 | T4, T6, T7 | `AgentPerformanceView.test.tsx` cards + no-history; `StatCard.test.tsx`; screen `dashboard-30-days.png` | c54f25c, e6bc050 |
| APD-AC8 | T4, T9 | `agent-stats-domain.test.ts` most-active; `agent-stats.it.test.ts` | 1d72415, 11c8954 |
| APD-AC9 | T4, T7, T9 | `agent-stats.it.test.ts` SQL sum = total = Σ slices (1e-9); view donut centres = TOTAL COST | 1d72415, 11c8954, c54f25c |
| APD-AC10 | T4, T7 | `agent-stats-cost.test.ts` slices by agent id; view slices + no cost; `AgentPerformanceView/helpers.test.ts` Other grouping, sums, colours | 1d72415, c54f25c, 5f5cc0d, 9e6889e |
| APD-AC11 | T7 | `AgentPerformanceView.test.tsx` table columns | c54f25c |
| APD-AC12 | T4, T6, T9 | `AcceptRate.test.tsx` 0/4/5; `agent-stats.it.test.ts` small_sample 4/5 | e6bc050, 1d72415, 11c8954 |
| APD-AC13 | T7 | `helpers.test.ts` accept-rate order both directions | c54f25c |
| APD-AC14 | T7, T8 | view row 'No runs in this period'; `StatsTab.test.tsx` empty window | c54f25c, b87ed60 |
| APD-AC15 | T7 | `helpers.test.ts`; view header sort by mouse and keyboard, aria-sort, URL | c54f25c |
| APD-AC16 | T7 | view row expansion without a request | c54f25c |
| APD-AC17 | T7, T8 | view View link carries the window; `StatsTab.test.tsx` | c54f25c, b87ed60 |
| APD-AC18 | T4, T10 | `agent-stats-parity.it.test.ts` every row = Stats tab, 6 windows | 11c8954, 1d72415 |
| APD-AC19 | T4, T8, T9 | `agent-stats.it.test.ts` past range leaves later data out; `StatsTab.test.tsx` | 1d72415, 11c8954, b87ed60 |
| APD-AC20 | T1, T9 | reviewer-core `cost`/`openrouter`/`run` tests; `adapters.test.ts`; `ci-domain.test.ts`; runner `artifact.test.ts`; `cost-source.it.test.ts` | 3131f98, 11c8954 |
| APD-AC21 | T4, T6, T7, T8, T9 | `agent-stats-cost.test.ts`; `CostProvenance.test.tsx`; view and Stats tab provenance; `agent-stats.it.test.ts` invariants | 1d72415, e6bc050, c54f25c, b87ed60, 11c8954 |
| APD-AC22 | T4, T6, T7, T8, T9 | `agent-stats-cost.test.ts`; `CostProvenance.test.tsx`; `StatsTab.test.tsx`; `agent-stats.it.test.ts` runs_without_cost | 1d72415, e6bc050, 11c8954 |
| APD-AC23 | T7, T8 | view and Stats tab skeletons, also after a window change and Retry; screens `*-loading.png` | c54f25c, b87ed60 |
| APD-AC24 | T7, T8 | view and Stats tab error + Retry; screens `*-error.png` | c54f25c, b87ed60 |
| APD-AC25 | T5, T7 | `StatsEmptyWindow.test.tsx`; view no-runs state; screen `dashboard-no-runs-in-window.png` | e6bc050, c54f25c |
| APD-AC26 | T7 | view 'No agents yet'; screen `dashboard-no-agents.png` | c54f25c |
| APD-AC27 | T4, T9 | `agent-stats-routes.it.test.ts` throwing LLM/GitHub/fetch doubles, all presets + custom range | 11c8954 |
| APD-AC28 | T5, T7, T8 | view and Stats tab fetch spies; browser network check in `docs/plans/agent-performance-dashboard.verify.md` | c54f25c, b87ed60 |
| APD-AC29 | T5, T7, T8 | `SyncCiButton.test.tsx`; view and Stats tab POST then GET; `ciMutations.ts:88` invalidates stats | e6bc050, c54f25c, b87ed60 |

## Self-check

- [x] Every AC has an ID, a priority and a verification hint
- [ ] Every AC is one EARS sentence with one trigger and one observable response. Most pass. APD-AC7, APD-AC11,
  APD-AC19 and APD-AC21 list the contents of one screen or one rule set as a single response, and APD-AC14 and APD-AC29
  name the state's effect on two places (row and Stats tab; success and failure of one click). They were kept compound
  to stay within the budget of 30 criteria; the planner may split them under new IDs.
- [x] Every input in a criterion has a row in Inputs & provenance
- [x] Every budget has an explicit unit
- [x] Every edge case maps to an AC or is marked "accepted" with a reason
- [x] Every design gap is resolved with an AC, a decision or a Delivery check; no designed control is a Non-goal
- [x] No implementation detail. Paths appear only as evidence (Existing system), in contract locations and in the
  Delivery checks; no new file paths, function names, layers or task steps
- [x] Status is Approved: no clarification marker remains, and approval was delegated by the owner (header)
- [x] Traceability table lists every AC-ID (APD-AC1 … APD-AC29)
