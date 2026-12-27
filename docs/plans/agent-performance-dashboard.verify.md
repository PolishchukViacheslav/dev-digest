# Verification: Agent Performance dashboard

Final gate for `specs/agent-performance-dashboard.md` and `docs/plans/agent-performance-dashboard.md`, run by
plan-verifier on 2026-12-27 against `origin/main`, then closed with the follow-up evidence below.

## Suites on the branch

| Package | Check | Result |
|---|---|---|
| server | `pnpm typecheck` · `pnpm arch:check` | clean · 0 errors (4 known circular-import warnings, 35 baseline entries) |
| server | unit lane (`--exclude '**/*.it.test.ts'`) | 91 files, 769 tests pass |
| server | integration lane (`.it.test`, testcontainers) | 30 files, 174 tests pass |
| client | `pnpm typecheck` · `pnpm lint` · `pnpm test` | clean · 0 errors · 110 files, 491 tests pass |
| reviewer-core | `npm run typecheck` · tests | clean · 8 files, 49 tests pass |
| agent-runner | `pnpm typecheck` · tests · `pnpm build` | clean · 7 files, 103 tests pass · bundle built |
| e2e | `./scripts/e2e.sh` (hermetic stack, agent-browser) | 7/7 flows pass on `526195c` |

## Matrix

All 29 criteria are closed; the AC → task → test → commit rows are in the spec's Traceability table. The verifier
first reported two rows as partial; both are closed by the evidence below.

### APD-AC28 — browser network check

API on the scratch database `devdigest_l08_shots` (20 agents, 20,002 runs), web app on :3300, headless Chrome
recording every request to the API (`Network.requestWillBeSent`):

| Interaction | Requests to the API |
|---|---|
| load `/agent-performance?days=30` | `GET /repos` · `GET /agent-performance?days=30` · `GET /repos/:id/pulls` (the shell's sidebar) |
| sort by Runs | none |
| sort again (reverse) | none |
| expand the first row | none |
| reload `?days=30&sort=runs&dir=desc` | the same three GETs as the first load |
| change the window to `days=1` | `GET /repos` · `GET /agent-performance?days=1` · `GET /repos/:id/pulls` |
| top-bar Refresh | `GET /agent-performance?days=1` |
| View on a row | the agent page's GETs, including `GET /agents/:id/stats?days=1` (the window travels with the link) |

Non-GET requests: **none**. Page errors: **none**.

### APD-AC29 — stats refetch after Sync CI

`client/src/lib/queries/ciMutations.ts:88` — `refresh().onSuccess` invalidates `agentStatsQueries.all()`, so both
screens refetch their current window after `POST /ci/refresh`; the unit tests assert one POST followed by one GET.
Sync CI against GitHub was not exercised live (no CI installation in the scratch database).

## Delivery checks

| DC | Status | Evidence |
|---|---|---|
| DC-1 | closed | spec header: Approved, no clarification marker |
| DC-2 | closed | `README.md` "Harness distribution" section |
| DC-3 | closed | `0019_tired_longshot.sql` = `ALTER TABLE "agent_runs" ADD COLUMN "cost_source" text;`, generated with `pnpm db:generate`, no applied migration edited |
| DC-4 | closed | suites above; the 27 `IntlError: ENVIRONMENT_FALLBACK` lines in a full client run come from unrelated existing suites (PR brief, onboarding tour, settings), none from this feature |
| DC-5 | closed | screenshots show the unchanged shell (sidebar, crumb, ⌘K, theme toggle, notifications, avatar) and agent editor |
| DC-6 | closed | title/subtitle, comparability caveat, disabled badge in the screenshots; agent cards at 30 days (`AgentCard.test.tsx`); Skill Stats tab renders (checked in the browser during the screenshot run) |
| DC-7 | closed | 28 screens in `specs/assets/agent-performance-dashboard/screens/` (`dashboard-small-sample` and `dashboard-agent-without-runs` are the 1-day and 30-day captures, which show those states) |
| DC-8 | closed | this file; spec Traceability table filled |
| DC-9 | closed | no programme vocabulary or milestone codes in names, commits, spec, plan or code |
| DC-10 | — | the branch is pushed once, after local verification |
| DC-11 | closed | `agent-runner/README.md` "Cost source in the artifact" |

## Latency and payload (spec Non-functional)

On `devdigest_l08_shots`, 20 requests per row: `/agent-performance` p95 11–162 ms (1 day … 366 days, budget 800 ms),
`/agents/:id/stats` p95 12–34 ms (budget 500 ms), largest response 32.5 KB (budget 64 KB).

## Security review

No exploitable issue. One low finding fixed before the push: a window starting in year 0000/0001 passed validation and
failed in Postgres with a 500; windows now may not start before 1970-01-01 (server 400 `invalid_window`, client
"date" rule; tests in `agent-stats-window.test.ts` and `statsWindow.test.ts`). Out of scope and unchanged: the global
error handler returns the raw message of unexpected 500s (`server/src/app.ts`).
