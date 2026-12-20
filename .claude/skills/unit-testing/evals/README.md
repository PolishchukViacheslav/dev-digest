# unit-testing skill: skill-creator cases

Cases that check whether the `unit-testing` skill changes how a model writes `*.test.ts` files. Each case is
run twice by skill-creator, with the skill and without it, and the two results are compared. The same cases,
ported, live in `evals/skills/unit-testing/` (run there with `pnpm eval:benchmark skills/unit-testing -n 5`).

## Layout (the one skill-creator and `claude plugin eval` read)

```
evals/
├── README.md
├── grade.mjs                      # grades a skill-creator iteration (code checks + LLM judge)
└── <case>/
    ├── prompt.md                  # settings block + the task, as a user types it
    ├── case.yaml                  # name + what a good result looks like
    ├── place-files.sh             # copies files/ into the run dir (claude plugin eval)
    ├── files/                     # the code under test, no hint comments
    └── graders/NN-<check>.md      # one assertion per file
```

Run output lives in `.claude/skills/unit-testing-workspace/iteration-N/` (git-ignored).

| Case | Code under test | What it probes |
|---|---|---|
| `session-expiry-clock` | `session.ts` | fixed clock, random ids, the expiry boundary |
| `review-summary-fake-llm` | `review-summary.ts`, `llm.ts` | fake `LLMProvider`, structure assertions, `generatedAt`, no snapshots |
| `stale-review-clock` (own case) | `stale-review.ts` | fake timers + fixed date, real timers in `afterEach`, unit not mocked, a comment before every `expect` |

## Graders: code first, LLM only for meaning

23 assertions. 18 are `type: regex` (checked by code, free and deterministic); 5 stay `type: llm`:
`tests-pass` ×3 (needs the vitest run, which only the run trace shows) and two semantic checks,
`expiry-boundary` and `structure-assertions`. Every grader keeps its original assertion as the `# description`
line, so `grade.mjs --llm-only` can still judge all of them with the LLM; on iteration-1 the code checks and the
LLM-only judgement agreed on 36 of 36 code-graded verdicts.

Patterns are plain JS regexes (`[\s\S]`, `(?=…)`, `(?!…)`); a whole-file rule is an anchored lookahead with
`match: not_contains` (e.g. "fake timers opened but never restored").

## Run

```bash
# 1. skill-creator: one subagent per case × {with_skill, without_skill}, outputs in
#    .claude/skills/unit-testing-workspace/iteration-N/<case>/<config>/outputs/
# 2. grade (code checks + Haiku judge, majority of 3 votes):
node .claude/skills/unit-testing/evals/grade.mjs .claude/skills/unit-testing-workspace/iteration-N
node .claude/skills/unit-testing/evals/grade.mjs .claude/skills/unit-testing-workspace/iteration-N --llm-only   # cross-check
# 3. aggregate + viewer: skill-creator's scripts.aggregate_benchmark and eval-viewer/generate_review.py --static
```

vitest for the runs resolves from `evals/node_modules` (the workspace has a `node_modules` symlink to it).
