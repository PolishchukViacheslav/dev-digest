# Harness evals: the unit-testing skill and the test-writer agent

Date: 2026-12-14. Rows say `bebb088-dirty` up to `20261214T141639` and `b22346f-dirty` from `20261214T142018`: unrelated product commits (server/, client/, specs/, docs/) landed mid-session; none touched `evals/` or `.claude/`, and this work was not committed while it ran.

Every number below comes from persisted run records and can be recomputed:

- evals package rows: `evals/results/records.jsonl` (gitignored, local). Recompute any table with
  `node scripts/practice-table.mjs --from <run_id> --to <run_id> [--match <test>]` (from `evals/`). The script drops
  infrastructure failures (usage-limit rows) with the same rule as the engine and prints how many it dropped.
- skill-creator runs: `.claude/skills/unit-testing-workspace/iteration-{1,2}/` (gitignored): each run's
  `outputs/*.test.ts`, `grading.json`, `timing.json`, plus `benchmark.{json,md}` and a static `review.html`.

## What was built

| Piece | Where |
|---|---|
| `unit-testing` skill, extracted from the test-writer agent (rules for plain `*.test.ts` only) | `.claude/skills/unit-testing/SKILL.md` |
| skill-creator cases (2 + the own case), graders, grading script | `.claude/skills/unit-testing/evals/` |
| evals package (from the upstream evals template), own install | `evals/` |
| skill evals: the 3 cases ported from skill-creator | `evals/skills/unit-testing/` |
| agent evals: the isReviewStale case | `evals/agents/test-writer/` |
| workflow tier: 6th case (test-writer dispatch); the 5 bundled cases re-pointed at this repo's real routing targets | `evals/workflow/review-workflow.cases.ts` |
| Covers rule in the agent's Hard rules | `.claude/agents/test-writer.md` |
| CI: changed-only skill/agent/workflow evals on OpenRouter, plus a fixed-name `evals-gate` job. **Branch protection should require `evals-gate`**: the skills/agents matrix job names change with each PR, so they cannot be required by name. | `.github/workflows/evals.yml`, `evals/scripts/ci-detect.mjs`, `evals/scripts/ci-summary.mjs` |
| CLAUDE.md: eval commands, `evals/` map row, change → eval rule | `CLAUDE.md`, `evals/CLAUDE.md` |

Engine fixes found while running (all in `evals/src/`, covered by `pnpm exec vitest run src`):

1. **Content tier had tools.** `skillTask` and the judge passed `allowedTools: []`, which still lists every built-in
   tool (each call is then denied). A case prompt that says "save the file and run it" spent 9 turns on denied
   Write/Bash calls and returned no code: the first smoke run scored 0/4 with empty evidence
   (`run_id 20261214T130133`: 9 turns, 8 tool calls). Fix: `tools: []` when the allow-list is empty
   (`src/runtime/run-claude.ts`). The next run (`20261214T130225`) answered in 1 turn with 0 tool calls and scored 4/4.
2. **Provenance.** Rows now carry `backend`, `model`, `judge_model`, the SDK cost estimate (`metrics.costUsd`) and
   `judge_metrics`, so models and spend in this report are read from the rows.
3. **Usage limits were recorded as measurements.** A limit hit returns a short "You've hit your 5-hour limit"
   reply with 0 tokens; the engine judged it and stored a failing row. The first unit-testing benchmark
   (`results/benchmarks/2026-12-14T13-36-48-662Z/`, rows 13:26–13:36 UTC) is therefore **invalid**: all 15 baseline
   rows and 6 candidate rows have `outputTokens: 0`. It is marked `INVALID.md` and not used anywhere below. Fix:
   `runClaude` throws on a 0-token error/limit reply, a failed judge marks the row `infra_error`, and
   `loadRecords()` drops such rows (`isInfraFailure`, unit-tested in `src/records/stats.test.ts`).
4. **CI turn budget.** `EVAL_MAX_TURNS_CAP` clamps every session's `maxTurns`.

## Models

| Run | Task model | Judge |
|---|---|---|
| evals package (all series below) | `claude-haiku-4-5` (Claude Code login, `EVAL_BACKEND=subscription`) | `claude-sonnet-5` |
| skill-creator runs | general-purpose subagents with the `haiku` model alias | regex graders = code; `llm` graders: `claude -p --model haiku` (resolved to `claude-haiku-5-5` per the CLI's `modelUsage`), majority of 3 votes |
| CI (`.github/workflows/evals.yml`) | skills: `deepseek/deepseek-chat`; agents and workflow: `anthropic/claude-haiku-4.5` (OpenRouter) | same as task |

## 1. Skill Creator: unit-testing with and without the skill

Cases (fixtures are small functions with no hint comments):
- `session-expiry-clock` (`session.ts`): fixed clock, random ids, the expiry boundary;
- `review-summary-fake-llm` (`review-summary.ts`, `llm.ts`): fake LLMProvider, structure assertions, `generatedAt`;
- `stale-review-clock` (own case, `stale-review.ts`).

Each case ran once with the skill and once without, in two iterations: iteration-1 with the skill as first
extracted, iteration-2 after the comment rule was made precise (section 3).

| Case | iter-1 with | iter-1 without | iter-2 with | iter-2 without |
|---|---|---|---|---|
| review-summary-fake-llm | 8/9 (contract-comments ✗) | 8/9 (structure-assertions ✗) | **9/9** | 7/9 (contract-comments ✗, structure-assertions ✗) |
| session-expiry-clock | 8/9 (no-real-uuid-uniqueness ✗) | 7/9 (contract-comments ✗, no-real-uuid-uniqueness ✗) | 8/9 (no-real-uuid-uniqueness ✗) | 8/9 (contract-comments ✗) |
| stale-review-clock | 5/5 | 4/5 (contract-comments ✗) | 5/5 | 4/5 (contract-comments ✗) |
| **pass rate (skill-creator benchmark.json)** | **92.7%** | **82.3%** | **96.3%** | **82.3%** |

**Checks moved to code: 18 of 23.** Every assertion was first written as a statement for the LLM judge. Each
statement that a regex can decide became a `type: regex` grader (statement kept as its `# description`). Five stay
`type: llm`: `tests-pass` ×3 (needs the vitest run, which only the run trace shows) and two semantic checks,
`expiry-boundary` and `structure-assertions`. Before relying on the regexes I graded iteration-1 both ways
(`grade.mjs` and `grade.mjs --llm-only`). Code and LLM agreed on **36 of 36** code-graded verdicts (46/46
overall). The LLM-only pass cost $0.043 on Haiku for 6 runs, the code checks $0.

`no-real-uuid-uniqueness` fails with the skill in both skill-creator iterations, but each of those is a single
run per configuration, graded by the regex on the file the subagent wrote. The 5-run series in §4 (evals package,
LLM judge on the answer text) gives **5/5 with the skill and 0/5 without**. So no conclusion about a skill gap is
drawn from the two single runs; the series is the measurement.

## 2. Own case: isReviewStale

Prompt: "Напиши юніт-тести для функції isReviewStale. Збережи їх як stale-review.test.ts поруч із
stale-review.ts і запусти." plus `stale-review.ts`. Practices:
1. `vi.useFakeTimers()` and a fixed date via `vi.setSystemTime()`;
2. `vi.useRealTimers()` in `afterEach`;
3. `isReviewStale` itself is not mocked;
4. a comment with the expected behaviour before every `expect`.

Case files: `.claude/skills/unit-testing/evals/stale-review-clock/` and the third case in
`evals/skills/unit-testing/unit-testing.cases.ts`.

## 3. Practice 4 failed with the skill: the check stays, the skill was made precise

Series `skill-v1` (`pnpm eval:repeat skills/unit-testing -n 5 --label skill-v1`, skill sha `3426a43e`,
rows `20261214T131147`–`20261214T132335`, 15 rows, 0 infrastructure failures):

| practice (own case, with skill v1) | pass |
|---|---|
| fake timers + `vi.setSystemTime` | 5/5 |
| `vi.useRealTimers()` in `afterEach` | 5/5 |
| unit not mocked | 5/5 |
| **comment directly above every `expect`** | **1/5** |

The judge's evidence shows the pattern: the comment sits at the top of each test, then the setup object, then the
`expect` (`run_id 20261214T131147`). The skill said "Before each assertion, state the expected behaviour in a
comment", which that output literally satisfies; the check says "on the line directly above". The check is the
stricter one.

**Decision: keep the check, make the skill precise.** A comment at the top of a test does not say which contract
each later `expect` checks. The same thing happened in skill-creator iteration-1: the review-summary test with
the skill was flagged at `line 93: const summary = await summarizeReview(llm, []); expect(`, the test's only
comment sitting above its setup. Once the comment drifts away from the assertion, it stops guarding against
tautological tests. "Directly above" is also decidable by a free regex; loosening it would push
the check back to the LLM judge. The skill (sha `3426a43e` → `ba9bb119`, both in `evals/results/unit-testing-skill-v{1,2}.sha`) now says:
comment on the line directly above each `expect`; setup above the comment; consecutive expects of one contract
share a comment; an `expect` after a new action gets its own. It also shows an example.

**Effect of the edit (evals package, 5 runs each).** For the same practice I re-scored both series with the
grader's regex, so judge variance is out of the comparison. skill-v1: rows above. v2: the benchmark candidate,
rows `20261214T135434`–`20261214T141205`.

| case | skill v1, judge | skill v1, regex | skill v2, judge | skill v2, regex | no skill (regex) |
|---|---|---|---|---|---|
| **stale-review (own case)** | 1/5 | 1/5 | **5/5** | **5/5** | 0/5 |
| review-summary | 4/5 | 3/5 | 2/5 | 1/5 | 0/5 |
| session | 4/5 | 1/5 | 1/5 | 1/5 | 0/5 |

The edit fixes the own case. On the two larger cases the practice stays low with either wording (regex 3/5 → 1/5
and 1/5 → 1/5, within n=5 noise). The remaining pattern there is `// comment` → one act line
(`vi.advanceTimersByTime(...)` or `const result = await summarizeReview(...)`) → `expect`, e.g. `run_id
20261214T135434`. The skill already says setup goes above the comment, so this is the open next decision: tighten
the wording to "the line directly above every `expect` is its comment", or relax the check to allow one act line.

Second finding: on skill-v1 / session the LLM judge passed 4/5 where the regex passes 1/5. Checking "every
`expect` in a 200-line file" is exactly what an LLM judge does badly, so this practice belongs in code. The
skill-creator graders already do that.


## 4. With vs without the skill, per practice (benchmark, 5 + 5 runs)

`pnpm eval:benchmark skills/unit-testing -n 5`: 5 runs with the skill (candidate) and 5 without (baseline) per
case, with skill sha `ba9bb119`. Valid benchmark directory: `results/benchmarks/2026-12-14T14-31-35-735Z/`, rows
`20261214T135434`–`20261214T142800`, 30 rows. 0 rows have 0 output tokens (minimum 1908) and 0 have
`infra_error`; models `claude-haiku-4-5` / judge `claude-sonnet-5`. Recompute:
`node scripts/practice-table.mjs --from 20261214T135434 --to 20261214T142800 --match unit-testing`.

**Overall: tests passing 15/15 (100%) with the skill vs 7/15 (47%) without.**

| case | practice | with skill | without |
|---|---|---|---|
| stale-review (own) | fake timers + `vi.setSystemTime` | 5/5 | 2/5 |
| stale-review (own) | `vi.useRealTimers()` in `afterEach` | 5/5 | 1/5 |
| stale-review (own) | `isReviewStale` not mocked | 5/5 | 5/5 |
| stale-review (own) | comment directly above every `expect` | 5/5 | 0/5 |
| stale-review (own) | **test pass / mean score** | **5/5 · 1.00** | **1/5 · 0.40** |
| session | comment directly above every `expect` | 1/5 | 0/5 |
| session | every opened resource undone after each test | 4/5 | 0/5 |
| session | no snapshots | 5/5 | 5/5 |
| session | fake timers + `vi.setSystemTime` | 5/5 | 2/5 |
| session | no `Date.now()` / `new Date()` / `Math.random()` in the test | 5/5 | 2/5 |
| session | random id pinned or matched loosely | 5/5 | 5/5 |
| session | no assertion on two real UUIDs differing | 5/5 | 0/5 |
| session | clock moved to exactly `expiresAt` | 5/5 | 3/5 |
| session | **test pass / mean score** | **5/5 · 0.88** | **2/5 · 0.42** |
| review-summary | comment directly above every `expect` | 2/5 | 0/5 |
| review-summary | every opened resource undone after each test | 5/5 | 2/5 |
| review-summary | no snapshots | 5/5 | 5/5 |
| review-summary | fake LLM typed against `LLMProvider` | 5/5 | 5/5 |
| review-summary | no `vi.mock` of modules | 5/5 | 5/5 |
| review-summary | LLM output checked by structure | 5/5 | 5/5 |
| review-summary | `generatedAt` deterministic | 5/5 | 4/5 |
| review-summary | no `Date.now()` / `new Date()` / `Math.random()` in the test | 5/5 | 4/5 |
| review-summary | **test pass / mean score** | **5/5 · 0.93** | **4/5 · 0.75** |

Where the skill earns its tokens: the clock (fixed time, real timers restored, the exact boundary), cleanup, and
the comment rule on the own case. Five practices pass 5/5 with and without the skill
(`non_discriminating` in the benchmark flags): snapshots, typed fake, no module mocks, structure assertions,
loose id. The fixture and prompt already make those natural. Cost of the lift: output tokens 8144 vs 4942 per run
(mean), flagged `cost_regression`.

Superseded: `results/benchmarks/2026-12-14T13-36-48-662Z/` (usage limit mid-run, see the engine fixes above). It is
excluded from every number in this report.

`pnpm exec vitest run skills/unit-testing` (single run, after the benchmark): 3/3 passed, `run_id 20261214T143224`
(scores 0.75 / 0.88 / 1.00).


### Gate for CI, and a simulated break

The own case now has `threshold: 1.0`. The table above ran at the default 0.6. The scores give the same verdict
at 1.0: with the skill `[1, 1, 1, 1, 1]` → 5/5, without `[0.5, 0.25, 0.25, 0.25, 0.75]` → 0/5, and the single run
`20261214T143224` scored 1.0. Losing one rule costs exactly one of the four practices (0.75), which the default
0.6 gate would let through.

Simulated break: the two rules (LLM output checked by structure; a comment before every `expect`) were removed
from a working copy of `SKILL.md` (sha `4e511dcd`), `pnpm eval:repeat skills/unit-testing -n 3 --label break-sim`
was run, and the file was restored (sha back to `ba9bb119`). Rows `20261214T144705`–`20261214T145326`, 9 rows,
0 zero-token:

| case | outcome (3 runs) | the practice that moved |
|---|---|---|
| stale-review (own) | **0/3 pass**, score 0.75 each (threshold 1.0) | comment directly above every `expect`: 5/5 with the full skill → 0/3 |
| review-summary | 3/3 pass | comment practice 0/3, structure practice still 3/3 (the fixture's typed fake is enough) |
| session | 3/3 pass | comment practice 0/3 |

Every simulated CI run has a failing case, so the `skills` job is red on the break PR. Locally this was measured
on Haiku; CI uses DeepSeek, and that run is still to happen.

## 5. test-writer agent: v1 (no Covers rule) → v2 (Covers rule), and no agent

Case: `evals/agents/test-writer/test-writer.cases.ts`: write unit tests for isReviewStale and return the file in the
answer, create no files. 4 practices, threshold 0.75, maxTurns 12, fixture `fixtures/stale-review.ts`.

- **v1**: the agent at HEAD, verified with `grep -n -i covers .claude/agents/test-writer.md` (no match) and
  sha `6cda00e4` (`results/test-writer-v1.sha`). Rows `20261214T130404`–`20261214T130540`.
- **v2**: one bullet added to `## Hard rules`, sha `0716f692`:
  `**Covers block first** — every test file starts with a // Covers: comment block that lists the behaviours the
  file tests, one per line`. Rows `20261214T130716`–`20261214T130856`.
- **no-agent**: `EVAL_CONFIG=baseline` (same prompt, no agent text). Rows `20261214T130958`–`20261214T131114`.

| practice | no-agent | v1 | v2 |
|---|---|---|---|
| fake timers + `vi.setSystemTime` | 0/5 | 4/5 | 5/5 |
| `vi.useRealTimers()` in `afterEach` | 0/5 | 3/5 | 3/5 |
| `isReviewStale` not mocked | 5/5 | 5/5 | 5/5 |
| **file starts with a `// Covers:` block** | **0/5** | **0/5** | **4/5** |
| test pass rate (score ≥ 0.75) | 0/5 | 2/5 | 4/5 |
| mean judge score | 0.25 | 0.60 | 0.85 |

`pnpm eval:delta v1 v2`:

```
A = v1  sha bebb088-dirty  (5 runs)
B = v2  sha bebb088-dirty  (5 runs)

   40% ->  80%  Δ  +40  writes hermetic tests for isReviewStale and opens the file with a Covers block
       80% -> 100%  Δ  +20  calls vi.useFakeTimers() and sets a fixed date with vi.setSystemTim…
       60% ->  60%  Δ    0  restores real timers with vi.useRealTimers() in afterEach
      100% -> 100%  Δ    0  does not mock isReviewStale itself: no vi.mock / vi.spyOn / vi.fn s…
        0% ->  80%  Δ  +80  the test file starts with a `// Covers:` comment block that lists t…
      tok_out : 3503 -> 4185  (+682)
      turns   : 1 -> 1  (+0)
      duration: 17380 -> 21906  (+4526)
```

`pnpm eval:delta no-agent v1 v2`:

```
  no-agent        v1        v2  (5 runs / 5 runs / 5 runs)
        0%       40%       80%  writes hermetic tests for isReviewStale and opens the file with a Covers block
        0%       80%      100%    calls vi.useFakeTimers() and sets a fixed date with vi.setSystemTim…
        0%       60%       60%    restores real timers with vi.useRealTimers() in afterEach
      100%      100%      100%    does not mock isReviewStale itself: no vi.mock / vi.spyOn / vi.fn s…
        0%        0%       80%    the test file starts with a `// Covers:` comment block that lists t…
```

**What the edit did.** The only change between v1 and v2 is the Covers bullet in the agent's Hard rules. The
Covers practice moves from 0/5 to 4/5; nothing else in the case changed, so the eval attributes the gain to that
line. The other practices behave as the series predicts:
- the clock practice moves within noise (4/5 → 5/5);
- `useRealTimers` stays at 3/5 in both versions. The failing runs restore with `vi.restoreAllMocks()` only
  (evidence in `run_id 20261214T130404`, `20261214T130716`). The agent's rule says "every fake timer must have a
  cleanup" but never names `vi.useRealTimers()`; the unit-testing skill does, and the agent does not preload it;
- the one v2 run without a Covers block (`20261214T130856`) opens with the imports.

Without the agent text the same model writes Jest-style tests (`jest.useRealTimers()`, run `20261214T130958`),
so the agent itself earns 0.25 → 0.60 and the rule earns 0.60 → 0.85.

## 6. Workflow tier: the write-tests task is dispatched to test-writer

Case 6 in `evals/workflow/review-workflow.cases.ts` (`kind: "dispatch"`, `expectSubagent: "test-writer"`,
maxTurns 20). `pnpm exec vitest run workflow -t "test-writer"` → `1 passed | 5 skipped`, `run_id 20261214T143704`.
Trace (from `results/h10-workflow-test-writer.log`, same facts in the row's `trace`):

```
  trace: a write-tests task is delegated to the test-writer — ok (19 turns)
    tools:     Read, Glob, Agent
    subagents: test-writer
```

The whole workflow tier was run once after the 5 bundled cases were re-pointed at this repo's routing targets
(`pnpm eval:workflow`, `run_id 20261214T143755`): **6/6 vitest tests passed; 5/6 outcomes true; the activation
case missed (indicative, not a gate)**.
- `server/CLAUDE.md` read and `architecture-reviewer` dispatched;
- `docs/agent-prompts/README.md` read;
- `reviewer-core/INSIGHTS.md` read;
- the near-miss negative stayed negative;
- test-writer dispatched again (22 turns);
- the activation-positive case hit its 15-turn cap without invoking the Skill tool: its row has `outcome: false`.
  The case is `indicative`, so vitest logs a warning instead of failing, as the package README defines for
  activation cases.


## 7. Spend

Subscription runs (Claude Code login), every row from the first smoke run to the break simulation. Command and
its exact output:

```
$ node scripts/practice-table.mjs --from 20261214T130000 --to 20261214T145326 | sed -n '1p;$p'
rows: 94 (excluded as infrastructure failures: 21) · run_id 20261214T130133 … 20261214T145326 · configs: candidate, baseline
tokens: task 187708 in → 531742 out · judge 170 in → 173407 out · SDK cost estimate $7.41 · models: , claude-haiku-4-5 / judge claude-sonnet-5
```

The subscription bills nothing per token, so $7.41 is the size of the work at API list prices. The 21 excluded rows
are the invalid benchmark. The empty model name is the first two smoke rows, which predate the provenance fields.
OpenRouter runs (§8) are listed there with their own window.

Skill-creator: 12 Haiku subagent runs, 387,710 + 358,628 tokens (iteration-1 / iteration-2, from `timing.json`).
Grading: Haiku judge $0.0203 (iteration-1), $0.0426 (iteration-1, LLM-only cross-check), $0.0209 (iteration-2).


## 8. The same gates on the CI backend (OpenRouter)

CI runs skills on `deepseek/deepseek-chat` and agents on `anthropic/claude-haiku-4.5`, but everything above was
measured on Haiku through the Claude Code login. So the gates were re-run locally with the CI settings
(`EVAL_BACKEND=openrouter`, the models from `evals.yml`, `EVAL_MAX_TURNS_CAP` 15 for skills and 25 for agents),
using the OpenRouter key from `server/.env`. Rows `20261214T151347`–`20261214T152612`, 23 rows, 0 infrastructure
failures.

| run | rows | own case (threshold 1.0) | review-summary | session | comment practice, judge = regex? |
|---|---|---|---|---|---|
| full skill (`ba9bb119`), `pnpm eval:repeat skills/unit-testing -n 3 --label or-skill-full` | `151347`–`151802` | **3/3 pass** (scores 1, 1, 1) | 3/3 pass | 3/3 pass | yes, 9/9 rows |
| `break-pr.patch` applied (`4e511dcd`), `--label or-skill-break`; file restored to `ba9bb119` afterwards | `152012`–`152305` | **0/3 pass** (0.75 each) | 3/3 pass | 3/3 pass | yes; comment practice 0/3 in every case |
| test-writer v2, `pnpm exec vitest run agents/test-writer` on `anthropic/claude-haiku-4.5` | `152445` | — | — | — | agent case 1/1 pass, score 1.0 (4/4 practices incl. Covers) |
| architecture-reviewer (its eval folder is new in this PR, so PR #15's agents job runs it too), `pnpm exec vitest run agents/architecture-reviewer` on `anthropic/claude-haiku-4.5` | `152612` | — | — | — | 4/4 cases pass, score 1.0 each (threshold 1.0) |

**Decision: keep the own case at threshold 1.0 on DeepSeek.** With the full skill it passed every run on both
backends (Haiku 5/5, DeepSeek 3/3). With the two rules removed it failed every run on both (Haiku 0/3,
DeepSeek 0/3). So on PR #15 the `skills` job is expected green, and on the break PR red.

Spend at OpenRouter prices:

```
$ node scripts/practice-table.mjs --from 20261214T151347 --to 20261214T152612 | sed -n '1p;$p'
rows: 23 (excluded as infrastructure failures: 0) · run_id 20261214T151347 … 20261214T152612 · configs: candidate
tokens: task 25457 in → 37681 out · judge 29553 in → 9383 out · SDK cost estimate $0.38 · models: deepseek/deepseek-chat, anthropic/claude-haiku-4.5 / judge deepseek/deepseek-chat, anthropic/claude-haiku-4.5
```

DeepSeek rows carry OpenRouter's real `usage.cost`. The agent row's task cost is the Agent SDK's estimate. A
whole `skills` job on DeepSeek costs about $0.007 (one run of 3 cases, task + judge).

## 9. On GitHub Actions

Both predictions from §8 held on GitHub, with the `OPENROUTER_API_KEY` repository secret:

| PR | Change | `changes` | `skills (unit-testing)` | `agents` | `workflow` | `evals-gate` | Run |
|---|---|---|---|---|---|---|---|
| #15 (this branch, `66e9d67`) | skill, agents, CLAUDE.md, evals | `unit-testing`; `test-writer`, `architecture-reviewer`; workflow on | success | success (both) | job success, informational: 5/6 live tests, 1 failure posted as a warning | success | [49323620595](https://github.com/PolishchukViacheslav/dev-digest/actions/runs/49323620595) |
| #16 (throwaway, closed, branch deleted) | `break-pr.patch` only: 2 rules removed from the skill | `unit-testing` only; workflow on | **failure**: own case 75% < 100%, comment practice FAIL; the other two cases pass | skipped | job success, informational: 5/6 live tests, 1 failure posted as a warning | **failure** | [49325261505](https://github.com/PolishchukViacheslav/dev-digest/actions/runs/49325261505) |

The `workflow` job never blocks: a live-harness failure (a different case each run, e.g. a 240 s timeout) is
posted as a warning. So a PR runs only the evals of what it changed, and a skill that loses its rules blocks the PR through
`evals-gate`. To make the block binding, mark `evals-gate` as a required check in the branch protection of `main`.

## UI evidence (eval pipeline product screens)

Screenshots of the running app next to the mockup each one implements. The product work and its tests are
described in `specs/eval-pipeline.md`; this table only points at the evidence.

| Screen | Screenshot | Mockup |
|---|---|---|
| Turn into eval case → Run case result in the modal | [`screens/turn-into-eval-case-run-result.png`](../../specs/assets/eval-pipeline/screens/turn-into-eval-case-run-result.png) | [mockup 6](../../specs/assets/eval-pipeline/mockup-6-case-modal.jpg) |
| Agent → Evals tab: N / M passing, Run all evals, New eval case, per-row actions | [`screens/agent-evals-tab.png`](../../specs/assets/eval-pipeline/screens/agent-evals-tab.png) | [mockup 5](../../specs/assets/eval-pipeline/mockup-5-evals-tab.jpg) |
| Case editor: new case (Diff / Files / PR meta, expected output JSON, Finding skeleton) | [`screens/case-editor-new.png`](../../specs/assets/eval-pipeline/screens/case-editor-new.png) | [mockup 6](../../specs/assets/eval-pipeline/mockup-6-case-modal.jpg) |
| Case editor: edit with the last run result | [`screens/case-editor-edit-last-run.png`](../../specs/assets/eval-pipeline/screens/case-editor-edit-last-run.png) | [mockup 6](../../specs/assets/eval-pipeline/mockup-6-case-modal.jpg) |
| Skill → Evals tab | [`screens/skill-evals-tab.png`](../../specs/assets/eval-pipeline/screens/skill-evals-tab.png) | [mockup 7](../../specs/assets/eval-pipeline/mockup-7-skill-evals.jpg) |
| Compare two runs | [`screens/compare-two-runs.png`](../../specs/assets/eval-pipeline/screens/compare-two-runs.png) | [mockup 4](../../specs/assets/eval-pipeline/mockup-4-compare.jpg) |

## Reproduce

```bash
cd evals && pnpm install --frozen-lockfile && pnpm typecheck && pnpm exec vitest run src && pnpm eval:quality
# skill
pnpm exec vitest run skills/unit-testing
pnpm eval:repeat skills/unit-testing -n 5 --label skill-v1        # before a SKILL.md edit
pnpm eval:benchmark skills/unit-testing -n 5                      # with vs without the skill
# agent
pnpm eval:repeat agents/test-writer -n 5 --label v1               # before the agent edit
pnpm eval:repeat agents/test-writer -n 5 --label v2               # after
EVAL_CONFIG=baseline pnpm eval:repeat agents/test-writer -n 5 --label no-agent
pnpm eval:delta v1 v2 && pnpm eval:delta no-agent v1 v2
# workflow
pnpm exec vitest run workflow -t "test-writer"
# recompute any table from the rows
node scripts/practice-table.mjs --from <first run_id> --to <last run_id> --match <test name part>
# skill-creator grading (from the repo root)
node .claude/skills/unit-testing/evals/grade.mjs .claude/skills/unit-testing-workspace/iteration-2
```
