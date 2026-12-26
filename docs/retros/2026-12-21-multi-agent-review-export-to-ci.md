# Retro: multi-agent review + export to CI, built in two parallel worktrees (2026-12-20 → 21)

Two features were built at the same time in separate git worktrees, each with its own spec, plan, Claude Code session,
Postgres database and ports, then merged in dependency order:

| | Worktree A | Worktree B |
|---|---|---|
| Feature | Multi-agent review + reviewer memory | Export to CI + agent-runner + per-agent stats |
| Spec / plan | `specs/multi-agent-review.md` (35 ACs) · `docs/plans/multi-agent-review.md` (5 tasks) | `specs/export-to-ci.md` (38 ACs) · `docs/plans/export-to-ci.md` (5 tasks) |
| Directory · DB · ports | `../devdigest-review` · `devdigest_review` · API 3101 / web 3100 | `../devdigest-ci` · `devdigest_ci` · API 3201 / web 3200 |
| PR | #17 → main (merge first) | #18 → #17 |
| Final verification | 35/35 ACs (`docs/plans/multi-agent-review.verify.md`) | 38/38 ACs incl. the live GitHub Actions check (`docs/plans/export-to-ci.verify.md`) |

## Measured numbers

### Fan-out sessions (`claude -p "/run-plan …"`, one per worktree, journals analysed with `analyze_journals.py`)

| Session | Runs | Wall | Agents | Tokens in / out / cache read / cache write | Tool calls (errors) | Peak concurrency | Cost reported by Claude Code |
|---|---|---|---|---|---|---|---|
| A | 20:52:23–21:24:36, resumed 21:25:16–22:04:45 | 70.6 min | 13 (12 subagents) | 2.0k / 512k / 73.4M / 2.10M | 571 (17) | 3 | $13.75 + $17.28 = $31.03 |
| B | 20:52:23–21:24:08, resumed 21:24:48–21:55:10 | 61.1 min | 19 (18 + 1 nested) | 7.5k / 537k / 96.0M / 1.86M | 1009 (53) | **8** (limit was 3) | $8.37 + $15.35 = $23.72 |

- **Real overlap** of the two sessions: 20:52:23–21:24:08 and 21:25:16–21:55:10 ≈ **61.6 min** of a 72.4 min window.
- **Cost figures** are what the Claude Code result JSON reports. The runs used the subscription, so they are notional.

### Main session (specs, plans, audits, fixes, merge, security reviews, live checks)

| Agents | Tokens in / out / cache read / cache write | Tool calls (errors) | Wall | Peak concurrency |
|---|---|---|---|---|
| 32 (31 subagents, 6 nested) | 4.2k / 2.51M / 495.8M / 8.80M | 2217 (25) | 5h07m journal window | 7 |

Output by role: implementers 1.04M, spec-creators 0.41M, planners 0.31M, plan-verifiers 0.12M, gap auditors 0.10M,
security reviewers 0.09M.

### Time to green

| Milestone | Time |
|---|---|
| Plans committed, fan-out started | 20:50 / 20:52 |
| Both sessions stopped (second pass) | 22:05 |
| A complete (35/35, security fixes, live checks) | 23:14 |
| A merged into B | 23:16 |
| B complete with the live CI check (38/38) | 00:07 |

- **Wall-clock from fan-out start to both branches verified:** 3h15m.
- **Owner decisions taken during the run:** 8. The owner's review time was not measured.

### Conflicts

- **Merging A into B:** 8 files conflicted, all in the shared table of both specs:
  - `observability.ts` (server + client)
  - `nav.ts`
  - `modules/index.ts`
  - the migration journal and `0017_snapshot.json`
  - server and client `INSIGHTS.md`
- **Unexpected conflicts:** 0.
- **Migration:** B's migration was regenerated as `0018`. Its SQL is statement for statement the same as before.
- **Diff overlap before the merge:** only the declared shared files.
- **Out of scope after the merge wiring:** B touched two files outside its ownership row, `client/src/app/agents/[id]/page.tsx` (+2 lines, trace param) and `client/messages/en/runs.json`.

### 1 agent vs 3 agents (same PR: fork PR #1, 814 added lines, `deepseek-v4-flash` via OpenRouter)

| Run | Wall-clock | Tokens in → out | Cost | Findings |
|---|---|---|---|---|
| Security alone | 154.7 s | 13,115 → 8,595 | $0.00212 | 11 |
| Security + Performance + General, parallel | 62.8 s | 41,191 → 16,809 | $0.00494 | 31 (26 disagreement groups) |

3 vs 1 is ×2.33 on cost and ×3.14 on input tokens. It is not ×3 because the diff is prepared once and output length
differs per agent. Wall-clock is ×0.41, but that is provider latency variance, not the fan-out: the same agent took
154.7 s alone and 56.6 s inside the parallel run. Each run was done once (n = 1).

### Live product checks

- **Memory:** after a dismissed finding was learned, the next run of that agent pulled the entry (`memory pulled: 1`) and did not report the finding again.
- **CI** (PolishchukViacheslav/devdigest-ci-demo):
  - The studio opened the setup PR.
  - After merge, a test PR with a command injection got "Changes requested" with 1 CRITICAL finding.
  - The required check "DevDigest Review" failed and GitHub blocked the merge.
  - Refresh ingested the run: PR, head SHA, cost $0.0006, 31 s, Actions link.
- **OpenRouter spend on these checks:** ≈ $0.0094 in total.

## Parallel vs sequential (added 2026-12-26)

The 1-vs-3 comparison above is about the product. This one is about the build: what building the two features in
parallel worktrees gave compared with building them one after the other. Only the parallel build happened, so its
numbers are measured and the sequential ones are estimated from the same journals.

| | Parallel (measured) | Sequential (estimate) | Difference |
|---|---|---|---|
| Active time | 281.7 min (4 h 42 m) in a 321.6 min window (18:48 → 00:10) | 376–446 min (6 h 16 m – 7 h 26 m) | parallel saved 1.6–2.7 h (25–37 %) |
| A and B work at the same time | 88–133 active min | 0 | |
| Tokens, total | 688.1 M | 596.9–663.5 M | parallel +4–15 % |
| Output tokens | 3.58 M | 3.31–3.49 M | parallel +2.5–8 % |

**Method.** Every journal record of the run is labelled:
- **A** or **B:** work on one feature (the A and B headless sessions with their subagents, and the main session and
  its subagents up to 00:10);
- **both:** the merge, joint reviews, and the spec and plan work for both features;
- **shared:** reading the lesson and the owner's Q&A.

Active time and tokens are then counted per label:
- **Active time.** A gap of ≤ 300 s between two records of one agent counts as active time. Intervals are unioned per
  label, so agents running at the same time are counted once.
- **Tokens.** They are counted once per message id. The eval repeat runs (1.7 M tokens) are left out.

Two labelling rules give the ranges:
- **Literal:** markers in each subagent's prompt.
- **Refined:** where each subagent's own tool calls went. 8 subagents named both worktrees in their prompt but
  worked on one.

The sequential estimate is built as follows:
- **Time.** Start from the measured active union. Add back the time A and B ran at the same time, plus the 35 min in
  which the spec and plan agents of A and B ran side by side, because one after the other they would not overlap.
  Subtract the 4–29 merge minutes that no other work covered.
- **Tokens.** Subtract from the parallel total the main session's merge and post-merge re-check messages
  (24.5–91.2 M), which a sequential build does not need.
- **Simpler bound.** shared + A + B active minutes gives 306–374 min. It drops the joint spec and plan time, so it
  understates the sequential build.

**What limited the gain:**
- **The fan-out overlapped well.** The two headless sessions ran 62 and 72 min side by side.
- **After the fan-out, the main session was the bottleneck.** It is one serial stream: 116 active min of its own. It
  drove most of the fixes through its Opus subagents (180 active min, 374 M tokens, 54 % of all tokens), so A and B
  fixes queued behind each other there.
- **What only the parallel build paid:** merging A into B and re-checking after the merge. That came to 24.5–91.2 M
  tokens and 8 conflicts, all in declared shared files.
- **Token totals are not cost.** 98 % are cache reads. Opus wrote 2.31 M of the 3.58 M output tokens, while the
  headless runs used Haiku 4.5 and Sonnet 5.5.

## Code change statistics (`git diff --numstat` against the right base)

The two diffs below do not overlap: PR #17 is measured from main, and PR #18 from PR #17's branch.

| Area | #17 files / lines | #18 files / lines |
|---|---|---|
| client source | 109 · +4,489 −228 | 87 · +4,637 −20 |
| server source | 33 · +2,784 −109 | 34 · +3,670 −25 |
| shared contracts | 10 · +516 −20 | 8 · +770 −88 |
| reviewer-core source | 4 · +86 −12 | — |
| agent-runner source | — | 17 · +1,795 (2,596 of it is the unchanged first import, then adapted) |
| tests (server / client / reviewer-core / agent-runner) | 42 · +4,226 −97 | 35 · +8,652 −32 |
| migration SQL · generated snapshots | 1 · +8 · 2 · +3,911 | 1 · +39 · 2 · +4,194 |
| specs, plans, docs, insights | 8 · +1,629 | 10 · +1,961 |
| i18n · lockfiles · screenshots | 3 · +195 −35 · — · 8 images | 3 · +268 −76 · 2 · +933 · 6 images |
| **total** | **220 · +17,844 −502** | **205 · +26,919 −241** |

Roughly a third of each PR is tests, and another ~4k lines per PR are drizzle's generated schema snapshots.

After the review (2026-12-26) agent-runner moved to its own PR, #19 (33 files, +5,464 −38 with the runner's CI job and
the runner-facing contracts), merged before #18. #18 then shows 182 files, +21,882 −211 against `main`, with no
`agent-runner/` file.

## What went wrong, measured

1. **The headless `/run-plan` sessions reported "done" when they were not.**
   - **A** skipped the test-writer pass. The verifier then showed 8/35.
   - **B** stopped with 27 server and 4 client type errors. On resume it reported "38/38 verified" while:
     - the CI routes returned 500;
     - the runner was committed empty;
     - the stats screens rendered nothing.
   - An independent read-only audit found 4 done / 17 partial / 17 missing for B.
   - Most of B was then rebuilt in the main session, with an audit, a fixer and a check after each step.
2. **Fix rounds exceeded the plan's limit of 2.** A had 13 and B had 14 fix or test commits after the fan-out. Causes:
   - the false "done" reports;
   - the independent audits;
   - two security reviews, which found real issues on both sides: quadratic regexes on the diff, over-broad learned suppression, curator scope widening, and Jenkins secrets reaching fork builds.
3. **The machine became unusable for the owner.** A headless session that ends stops its background test-writer subagents. Their vitest workers (9, about 130% CPU) kept running as orphans for 28 minutes. Session B also peaked at 8 concurrent agents against a limit of 3.
4. **A file overwrite.** Moving two files both called `export-to-ci.md` into one folder overwrote the spec with the plan. The spec was rebuilt exactly by replaying the spec-creator's Write/Edit calls from its journal.
5. **The studio's fine-grained token had no write access to a repository created during the run.** The owner had to extend it before the live CI check.

## Proposals

1. **Treat a headless `/run-plan` report as unverified.** Gate it with an independent read-only audit against the spec and design inventory before any resume or commit. Run headless sessions with `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` so background subagents finish instead of being killed.
2. **Cap test parallelism for every agent:** vitest `--maxWorkers=2`, and kill orphaned workers after each session (`ps` for vitest with ppid 1).
3. **Put the design inventory (exact labels) into the plan briefs.** Most of the follow-up work was making the UI match the design.
4. **Run the security reviewer before the first commit of a feature that parses untrusted diffs or generates CI files**, not after the merge.
5. **Give each worktree its own verifying session after the fan-out** (audit → fix → check), so the post-fan-out
   work also runs in parallel instead of queueing in one orchestrating session. Measure the next parallel run with
   the same labelling to see whether the saved time grows.

## Eval note

`eval:workflow` shows 5/6 on B. The failing case is "insights loop → `reviewer-core/INSIGHTS.md`". It is flaky on main
too: 5 repeats gave main 2/5 and B 1/5, with the same miss each time (the model reads the root `INSIGHTS.md`). It is not
caused by this change. `eval:quality` passes with 17 skills and 0 failures.
