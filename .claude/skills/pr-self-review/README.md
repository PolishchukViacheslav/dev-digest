# pr-self-review

Team-owned skill (ours, not vendored, so not in `skills-lock.json`). A local pre-PR gate: it runs the team's
architecture skills on the files a change touches and blocks the commit on any CRITICAL finding.

**Current version: 1.0.0** (see [Changelog](#changelog))

This file is for people who maintain the skill. **The agent never reads it.** Claude Code loads `SKILL.md` when
someone types `/pr-self-review` (or the git hook runs it headless); the reviewer agents read
`references/severity-map.md`. Anything an agent must know goes there, never here.

## How it works

```
git commit ─▶ .githooks/pre-commit ─▶ scripts/hook.sh --staged
/pr-self-review [--branch|--staged|paths] ─┐          │
                                           ▼          ▼
                 collect.mjs: diff → route files to skills → chunks → manifest (cache key)
                                           │   nothing in scope → exit 0 · cached verdict → reprint
                 depcruise.mjs: dependency-cruiser on changed server/src files (hook: blocks here, no tokens spent)
                                           │
   one reviewer agent per chunk, in parallel: pr-review-frontend-arch · -react · -next · -onion
                                           │
                 pr-review-verifier: tries to refute every CRITICAL
                 (hook: its own `claude -p --agent pr-review-verifier` session, run by hook.sh)
                                           │
                 gate.mjs: grounding · dedupe · report.md/json · runs.jsonl → exit 0 pass / 1 blocked
```

The LLM only produces findings. `gate.mjs` decides. It drops findings outside the diff, and it downgrades a
CRITICAL that is unverified, off the added lines, or whose quote does not match. In headless mode `hook.sh`
runs two schema-checked sessions, the reviewers and then the verifier, and hands both `structured_output`s to
the gate. The model never touches the verdict and cannot skip verification. In the first real run the
headless orchestrator did skip its verify step, which is why the hook now owns it. A session started with
`--agent pr-review-verifier` (restricted `tools:`) answers in text even with `--json-schema`, so
`parseClaudeOutput` falls back to the JSON block in `result`. Reviewers get
`diff-<chunk>.txt`, the diff annotated with new-file line numbers, because counting lines in a raw patch put a
real finding 6 lines off.

| Skill | Files | Deterministic check |
|---|---|---|
| react-frontend-architecture | `client/src/**/*.{ts,tsx}` | — |
| react-best-practices | `client/src/**/*.tsx`, `use*.ts`, `client/src/lib/hooks/**` | — |
| next-best-practices | `client/src/app/**`, files with `'use client'`, `server-only` or `next/*` imports, `client/next.config.*` | — |
| onion-architecture | `server/src/**/*.ts` | dependency-cruiser (`--ignore-known`) |

Excluded: `client/src/vendor/shared/**`, `server/src/db/migrations/**`, `*.d.ts`, files with no added lines.
Out of scope in v1: `reviewer-core/`, `e2e/`, `scripts/`, docs.

## Layout

```
.claude/skills/pr-self-review/
├── README.md                     maintainers' guide + changelog (agent never reads it)
├── SKILL.md                      orchestrator: collect → depcruise → parallel agents → verifier → gate
├── references/
│   ├── severity-map.md           rule IDs per skill and when each may be CRITICAL (read by every agent)
│   ├── findings.schema.json      reviewers' contract; also passed to claude -p --json-schema
│   └── verdicts.schema.json      verifier's contract for the hook's verifier session
├── scripts/
│   ├── lib.mjs                   pure logic: diff parsing, routing, chunks, depcruise mapping, grounding, verdict, rendering
│   ├── io.mjs                    git and fs helpers
│   ├── collect.mjs · depcruise.mjs · gate.mjs   CLIs (each has a usage header)
│   ├── hook.sh                   headless gate for git hooks and the terminal
│   └── lib.test.mjs · cli.test.mjs              node --test, no LLM
└── evals/                        claude plugin eval cases (schema 1.1), each builds a throwaway repo

Outside the skill folder:
.claude/agents/pr-review-{frontend-arch,react,next,onion}.md   reviewers: one preloaded skill each, Read/Grep/Glob only, sonnet
.claude/agents/pr-review-verifier.md                           all four skills preloaded, opus
.githooks/pre-commit                                           shim → hook.sh --staged
scripts/install-hooks.sh                                       git config core.hooksPath .githooks
```

Run output goes to `$(git rev-parse --absolute-git-dir)/pr-self-review/<key>/` (manifest, annotated per-chunk
diffs, `depcruise.json`, `claude.json`, `verifier.json`, `report.md`, `report.json`), kept for the last 20 runs. Every final verdict also
appends one line to `…/pr-self-review/runs.jsonl` (mode, counts, cost, downgrades). That line is the data for
tuning prompts and the severity map. `<key>` hashes the diff, the mode and the rule files listed in
`FINGERPRINT_FILES` (`lib.mjs`), so changing a skill invalidates the cache.

## Using it

```sh
scripts/install-hooks.sh                        # once per clone; pre-commit then runs on every commit
/pr-self-review                                 # in Claude Code: the whole branch vs origin/main
/pr-self-review --staged                        # only what the next commit records
.claude/skills/pr-self-review/scripts/hook.sh --branch   # same gate from a terminal, exit code included
```

| Variable | Effect |
|---|---|
| `PR_SELF_REVIEW_MODE=warn` | Report and log, never block. Start the rollout with this |
| `PR_SELF_REVIEW_STRICT=1` | Block when the LLM review cannot run (default: dependency-cruiser only, with a banner) |
| `PR_SELF_REVIEW_LLM=off` | dependency-cruiser only |
| `PR_SELF_REVIEW_BUDGET_USD` | `--max-budget-usd` for the headless run (default 3; a client-side estimate, may overshoot slightly) |
| `PR_SELF_REVIEW_MODEL` | `--model` for the headless orchestrator; the agents keep their own `model:` |
| `PR_SELF_REVIEW_TIMEOUT` | Seconds before the headless run is killed (default 900) |

`git commit --no-verify` skips any local hook; only a required CI check can enforce the rules on merge.

## Changing the skill

1. **Severity or a rule ID** → `references/severity-map.md`. When a source skill renames a rule or changes a
   severity (a MAJOR bump in its README), update the map in the same change.
2. **Routing** (which files go to which skill) → `routeFile` in `scripts/lib.mjs`, its test in `lib.test.mjs`,
   and the table above.
3. **A new reviewer skill** → an entry in `SKILLS` (`lib.mjs`), a routing rule, an agent in `.claude/agents/`
   modelled on the existing four, a section in the severity map, the skill enum in `findings.schema.json`, the
   agent and skill files in `FINGERPRINT_FILES`, and the verifier's `skills:` list.
4. **Agent prompts** → `.claude/agents/pr-review-*.md`. Keep the output contract identical across them.
5. **Verify** (below), **bump the version** here and **add a changelog entry**.

### Versioning

| Bump | When |
|---|---|
| MAJOR | A severity changes so the same code gets a different verdict, a skill is removed from the gate, the findings contract changes |
| MINOR | A new reviewer skill, a new deterministic check, new routing that reviews more files, a new env switch |
| PATCH | Prompt wording, examples, report formatting, bug fixes that keep verdicts the same |

## Verifying

```sh
node --test '.claude/skills/pr-self-review/scripts/*.test.mjs'     # deterministic layer, ~1 s, no LLM
PR_SELF_REVIEW_LLM=off .claude/skills/pr-self-review/scripts/hook.sh --staged   # hook path without tokens

# evals: full Claude sessions, they cost money (3 runs per case + a no-skill baseline by default)
claude plugin eval .claude/skills/pr-self-review --scaffold --allow-tools Bash Read Grep Glob Agent Skill
claude plugin eval .claude/skills/pr-self-review --case blocks-on-critical --runs 1 --scaffold --allow-tools Bash Read Grep Glob Agent Skill
```

Each eval's `place-files.sh` builds a throwaway git repo in the run directory: a copy of the repo's skills and
agents (without `evals/`, so graders never leak), a committed base and a staged change. The fixture code
never names its planted defects (root `INSIGHTS.md`).

## Changelog

Newest first. Each entry: version, date (YYYY-MM-DD), then Added / Changed / Removed / Fixed.

<!--
### X.Y.Z — YYYY-MM-DD
**Added**
- …
**Changed**
- …
-->

### 1.0.0 — 2026-11-29

Initial version, from the plan "План: скіл pr-self-review".

**Added**
- `SKILL.md` orchestrator with interactive (`--branch`, `--staged`, paths) and headless (`--manifest`) modes.
- Four reviewer agents (one preloaded skill each) and an adversarial verifier.
- Deterministic layer: `collect.mjs` (routing, chunks of ≤1500 diff lines, partial-staging warning, cache key),
  `depcruise.mjs` (onion rules via dependency-cruiser, baseline ignored), `gate.mjs` (grounding, dedupe,
  verifier verdicts, report, `runs.jsonl`), 22 `node --test` tests.
- `hook.sh` with recursion guard, dependency-cruiser fail-fast, cache, a reviewer session and a separate
  verifier session (`--agent pr-review-verifier`), budget and timeout per session, a clean environment for the
  nested `claude -p`, and fail-open on tooling problems unless `PR_SELF_REVIEW_STRICT=1`.
- Reviewer diffs annotated with new-file line numbers.
- Claude output parsing that accepts `structured_output` or a JSON block in `result` (needed for `--agent` sessions).
- Quote check that also tries the HTML-entity-decoded quote (a real run returned `=&gt;` for `=>`).

Measured on a 3-file probe (Sonnet orchestrator and reviewers, Opus verifier): 80–144 s and $0.43–0.75 per
headless run; both planted CRITICALs (NXT-1, R6) were found, verified and blocked, and the verifier refuted an
over-severe R2.
- `PR_SELF_REVIEW_MODE=warn` for a report-only rollout.
- `.githooks/pre-commit` and `scripts/install-hooks.sh`.
- Four eval cases: `blocks-on-critical`, `passes-clean-diff`, `legacy-context-no-block`, `out-of-scope-only`.
