# run-plan

Team-owned skill (ours, not vendored, so not in `skills-lock.json`). Executes an Approved Implementation Plan:
implementer waves over the plan's DAG, one round of checks per wave, architecture review with a bounded fix
loop, and `plan-verifier` as the final gate.

**Current version: 1.0.0** (see [Changelog](#changelog))

This file is for people who maintain the skill. **The agent never reads it.** Claude Code loads `SKILL.md`
when someone types `/run-plan`. Anything the agent must know goes there, never here.

## Where it sits

```
/spec → spec-creator → specs/<date>-<slug>.md (Approved by a person)
      → implementation-planner → docs/plans/<slug>.md (Approved by a person)
      → /run-plan  ← this skill
      → you commit → /pr-self-review → PR
      → /workflow-retro (optional, manual)
```

`run-plan` starts from the plan and never writes a spec or a plan. It is manual only
(`disable-model-invocation: true`): a run spends real tokens and changes the working tree, so a person starts it.

## Flow

```mermaid
flowchart TD
    A["/run-plan docs/plans/slug.md"] --> B{"Plan Status Approved?<br/>Spec Status Approved,<br/>no NEEDS CLARIFICATION?"}
    B -- no --> R["Refuse: name file, field, value"]
    B -- yes --> C["Read DAG: tasks, Satisfies, Owned paths, Depends-on<br/>baseline: git status + git stash list"]
    C --> D["Next wave: ready tasks, disjoint Owned paths,<br/>max N (default 3); --single = 1"]
    D --> E["implementer x k in one message<br/>brief: task + AC-IDs + owned paths + forbidden ops<br/>tests of own files only"]
    E --> F["Main session, once per wave:<br/>git stash list, git status,<br/>typecheck + unit tests per touched package"]
    F -- red --> G["Failing lines back to the owner<br/>(1 retry, then stop)"]
    G --> F
    F -- green --> H{"Tasks left?"}
    H -- yes --> D
    H -- no --> T{"--with-tests?"}
    T -- yes --> TW["test-writer per package<br/>tests from the spec ACs"] --> AR
    T -- no --> AR["architecture-reviewer (sonnet) on the diff"]
    AR -- "critical/high" --> FX["implementer fixes by owned path<br/>checks, re-review touched files"]
    FX -- "fewer than 2 rounds, progress made" --> AR
    FX -- "2 rounds or no progress" --> PV
    AR -- PASS --> PV["plan-verifier (sonnet)<br/>AC → task → test → commit"]
    PV --> V["docs/plans/slug.verify.md"]
    V --> Z["Report + suggest: commit, /pr-self-review, /workflow-retro"]
```

## Design decisions

| Decision | Why |
|---|---|
| Refuse unless plan **and** spec are Approved | Approval is the human checkpoint of the pipeline. Running a Draft plan turns the skill into a planner. |
| Waves by Owned paths, default 3 in parallel | Implementers share one checkout (no worktrees). Disjoint paths keep them out of each other's files; 3 keeps the per-wave check readable and the token burst bounded. `--max-parallel` changes it. |
| Forbidden ops in every brief | Root `INSIGHTS.md`, 2026-12-06: two parallel implementers ran `git stash` / `stash pop` and hid each other's edits; one stash was still listed when they reported done. Hence `git stash list` against a baseline after every wave. |
| Implementers run only their own test files; the main session runs the suites once per wave | In earlier parallel runs each implementer re-ran its package's full suite, so a wave of k paid for the same suite k times. |
| Reviewers on sonnet (`model: "sonnet"` on the Agent call) | Both are structured, read-only checks against written rules. The override keeps the model fixed even if an agent file changes its default. |
| Fix loop capped at 2, stop on no progress | Bounds the cost of a run; what two rounds leave is usually a design question for a person. |
| `plan-verifier` is the last step and does not trigger fixes | It is the gate. Its `missing`/`partial` P1 rows are offered as one more round, never run automatically. Without commits its rows read `uncommitted`, which is expected until the user commits. |
| `test-writer` only with `--with-tests` | Tests should come from the spec's ACs and verification hints, not from the code just written; keeping it opt-in also saves a pass when the plan's tasks already carry their tests. |
| No commits unless asked | The user owns branching and commits. Per-step commits are opt-in through the run notes, by explicit path. |
| `/workflow-retro` only suggested | Retros are manual by design (see that skill's README). |

## Inputs it relies on

From `implementation-planner`'s plan template: the header table rows `Status`, `Spec`, `Execution mode`; task
blocks `- **T<n> — …**` with `Satisfies`, `Action`, `Module`, `Type`, `Skills to use`, `Owned paths`,
`Depends-on`, `Known gotchas`, `Acceptance`; the `AC coverage` table; the `Execution brief` section. From
`spec-creator`'s template: the header row `Status` and `[NEEDS CLARIFICATION: …]` markers.

If either template changes those names, update `SKILL.md` steps 1, 2 and 6 in the same change.

## Layout

```
.claude/skills/run-plan/
├── README.md   maintainers' guide + changelog (agent never reads it)
└── SKILL.md    gate → DAG → waves → per-wave checks → [tests] → review + fix loop → verify → report

Agents it launches: .claude/agents/{implementer,test-writer,architecture-reviewer,plan-verifier}.md
Writes: docs/plans/<slug>.verify.md · .git/run-plan-<slug>.diff (review input, untracked)
```

## Changing the skill

1. Keep `SKILL.md` and the Mermaid flow above in step.
2. A new flag goes into the `argument-hint`, the arguments table and this README.
3. Check by hand (below), bump the version, add a changelog entry.

### Versioning

| Bump | When |
|---|---|
| MAJOR | Gate rules change (what counts as Approved), the skill starts committing by default, a stage is removed |
| MINOR | New flag, new stage, new per-wave check |
| PATCH | Wording, brief tweaks that keep the behaviour |

## Checking

No eval suite yet. By hand, on a small Approved plan with two independent tasks:

- a Draft plan or a Draft spec is refused before any agent starts;
- the two tasks go out in one message, and `git stash list` is unchanged after the wave;
- the suites run once per wave in the main session, not inside each implementer (check the implementers'
  tool calls, or `/workflow-retro deep`);
- `docs/plans/<slug>.verify.md` exists, and `git status` shows no commit was made.

## Changelog

Newest first. Each entry: version, date (YYYY-MM-DD), then Added / Changed / Removed / Fixed.

### 1.0.0 — 2026-12-06

**Added**
- `SKILL.md`: Approved-plan and Approved-spec gate, wave scheduler over Owned paths, implementer brief with
  forbidden git ops and own-tests-only, per-wave checks (stash list, status, typecheck, unit tests),
  optional `test-writer`, `architecture-reviewer` with 2 fix rounds, `plan-verifier` matrix saved to
  `docs/plans/<slug>.verify.md`, report with next steps.
