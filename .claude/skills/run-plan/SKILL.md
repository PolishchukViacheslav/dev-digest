---
name: run-plan
description: Manual executor for an Approved DevDigest Implementation Plan (docs/plans/<slug>.md from implementation-planner, built on an Approved spec). Runs the plan's task DAG in waves of implementer subagents, in parallel only when Owned paths do not overlap; runs typecheck and unit tests and checks git state once per wave; then architecture-reviewer with at most 2 fix rounds, then plan-verifier as the final gate, saving its AC → task → test → commit matrix to docs/plans/<slug>.verify.md. Run /run-plan <docs/plans/<slug>.md> [--single] [--with-tests] [--max-parallel N]. Does not write specs or plans, and never commits, pushes or opens a PR unless the user asked for per-step commits.
argument-hint: "<docs/plans/<slug>.md> [--single] [--with-tests] [--max-parallel N]"
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Agent, SendMessage, Edit(docs/plans/*.verify.md), Bash(git status *), Bash(git stash list), Bash(git diff *), Bash(git log *), Bash(git rev-parse *), Bash(pnpm --dir *), Bash(npm --prefix *)
---

# Run plan

Takes an Approved Implementation Plan to reviewed, verified code in the working tree. You orchestrate in the
main session: agents implement, review and verify; you run the checks between waves and keep only their final
reports in context. You never edit product code, the plan or the spec yourself.

Arguments: `$ARGUMENTS`

| Token | Meaning | Default |
|---|---|---|
| `<plan path>` | `docs/plans/<slug>.md`. Required. | — |
| `--single` | One implementer at a time, in plan order. | the plan's `Execution mode` |
| `--with-tests` | Add a `test-writer` pass after implementation. | off |
| `--max-parallel N` | Most implementers in one wave. | 3 |
| other text | The user's notes for this run, e.g. "commit after each wave". | — |

No plan path: ask for it and stop. Say in one line how you read the arguments before step 1.

## Steps

1. **Gate.** Read the plan's header table.
   - `Status` must start with `Approved`. Otherwise refuse: the plan goes back to `implementation-planner`.
   - `Spec` names `specs/…md` or `<package>/specs/…md`. Read that spec's header: its `Status` must start
     with `Approved`, and it must contain no `[NEEDS CLARIFICATION` marker. Otherwise refuse: the spec goes
     back to `spec-creator` (`/spec`).
   - A refusal names the file, the field and its value, and stops. Never run part of a plan.
2. **Read the DAG.** For every task `T<n>` take `Satisfies` (AC-IDs), `Action`, `Module`, `Type`,
   `Skills to use`, `Owned paths`, `Depends-on`, `Known gotchas`, `Acceptance`, and the plan's
   `Execution brief` section. Stop if a `Depends-on` names a missing task or the graph has a cycle.
   Record a baseline: `git status --short` and `git stash list` (other people may have changes in this
   checkout; they are not yours to judge).
3. **Plan waves.** A wave is a set of ready tasks (every `Depends-on` done), taken in plan order, at most
   `--max-parallel`, whose Owned paths do not overlap: no shared file, no path inside another's directory
   or glob. Single-agent mode (`--single`, or the plan says `single-agent`): one task per wave. Print the
   waves in one line, e.g. `W1 T1 · W2 T2 ∥ T3 · W3 T4`.
4. **Run a wave.** Launch one `implementer` per task, all in one message. Then wait for **every** one of them
   before going on, background ones included. The brief, filled in per task:

   ```
   Implement <T-id> of the Approved plan <plan path>; spec <spec path>.
   Task block (verbatim from the plan):
   <task block>
   Acceptance criteria: <AC-IDs from Satisfies>. Read their rows in the spec; plan-verifier checks them.
   Owned paths, the only files you may edit: <paths>
   Running now, hands off: <T-id: paths; …> | none
   Forbidden: git add, commit, stash (pop too), checkout -- <file>, restore, reset, or any other git write;
   biome --write or any formatter beyond your own files; lockfiles; files outside your Owned paths.
   Compare with HEAD read-only (git diff, git show HEAD:<path>), never by stashing.
   Tests: run only the test files that cover your Owned paths, e.g.
   pnpm --dir server exec vitest run <file>. Do not run the package's full suite; the main session runs
   it once after the wave.
   Report in your output format and list every file you changed.
   ```

   Paste paths, not file contents. Add the plan's `Execution brief` lines if it has any the brief lacks.
5. **Check the wave** (main session, once per wave).
   - `git stash list` must equal the baseline. A new entry: stop and tell the user. Do not pop or drop it.
   - `git status --short` against the baseline: a file changed outside the wave's Owned paths is scope drift;
     name it and the likely task in the report, and ask the user before going on.
   - For each package the wave touched, run once:

     | Package | Commands |
     |---|---|
     | server | `pnpm --dir server typecheck` · `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'` |
     | client | `pnpm --dir client typecheck` · `pnpm --dir client test` |
     | reviewer-core | `npm --prefix reviewer-core run typecheck` · `npm --prefix reviewer-core test` · then server typecheck |
     | mcp-server | `pnpm --dir mcp-server typecheck` · `pnpm --dir mcp-server test` |
     | `server/src/vendor/shared` | typecheck server, client and reviewer-core |

     Integration tests (`*.it.test.ts`, Docker) and e2e (`scripts/e2e.sh`) are not run per wave; list
     the ones the plan's Acceptance names as "for the user" in the report.
   - Red: send the failing lines to the implementer that owns the failing file (SendMessage keeps its
     context). One retry per wave. Still red: stop and report.
   - Green: mark the wave's tasks done and go back to step 3 until every task is done.
   - Per-step commits only if the user asked for them: after a green wave, commit the wave's Owned paths by
     explicit path (never `git add .`), one commit per task.
6. **Tests (`--with-tests` only).** One `test-writer` per touched package, in one message. Brief: the spec
   path, the AC-IDs and their verification hints, the plan's `AC coverage` table, and "write the tests from
   the acceptance criteria, not from the implementation; only test files; run only your new test files".
   Then step 5's checks.
7. **Architecture review.** Save the run's diff with
   `git diff > "$(git rev-parse --git-dir)/run-plan-<slug>.diff"` and list the new files from `git status`.
   Launch `architecture-reviewer` with `model: "sonnet"`, giving the plan path, the diff path and the
   changed and new files (it has no Bash).
   - Gate PASS (no critical or high): go to step 8. Medium and low findings go into the report only.
   - Gate FAIL: group the critical and high findings by Owned path and send each group to an `implementer`
     (parallel only for disjoint paths): "fix exactly these findings, stay in these paths", with each
     finding's file:line, rule and recommendation. Run step 5's checks, then review again only the files
     the fix touched.
   - At most **2** fix rounds. Stop early when a round resolves nothing. Findings left after that go to
     the user.
8. **Verify.** Launch `plan-verifier` with `model: "sonnet"`, giving the spec path, the plan path and
   the base ref (`origin/main`). Write its answer verbatim to `docs/plans/<slug>.verify.md` under one
   header line: `Generated by /run-plan on <date>; base <ref>; <n> uncommitted files`. Without commits the
   matrix marks rows `uncommitted`; that is expected. Do not start another fix round from its rows;
   offer one if a P1 row is `missing` or `partial`.
9. **Report** (format below). Then suggest, without running them: commit the work, `/pr-self-review`
   before the PR, and `/workflow-retro` to review this run's cost.

## Rules

- Start only from an Approved plan on an Approved spec. Never write or edit a spec, a plan or product code.
- No git writes unless the user asked for per-step commits. Never push, merge or open a PR.
- Parallel only on disjoint Owned paths. One message per wave, and wait for every agent in it.
- The full suites run once per wave in the main session, never inside every implementer.
- Keep context lean: agents' final reports only, no pasted transcripts or file contents.
- Blocked is a valid result. Say what blocks and who decides; never report a partial run as done.

## Report format

```
## Run plan — <feature>

Plan: `docs/plans/<slug>.md` (Approved <date>) · Spec: `specs/<…>.md` (Approved <date>) · mode: multi | single
Waves: W1 T1 · W2 T2 ∥ T3 · …   Tasks done: <n>/<m>

| Wave | Tasks | Checks (typecheck · unit) | Retry | Notes |
|---|---|---|---|---|

Architecture review (sonnet): PASS | FAIL — <crit/high>, fix rounds <i>/2, left for you: <list | none>
Plan verifier (sonnet): PASS | REVIEW | FAIL — <closed n/m> · matrix: `docs/plans/<slug>.verify.md`
For the user: <integration / e2e checks named in Acceptance> · git: <n> files uncommitted, stash list unchanged
Next: commit · /pr-self-review · /workflow-retro
```
