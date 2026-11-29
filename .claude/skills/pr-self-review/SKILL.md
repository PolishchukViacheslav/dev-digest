---
name: pr-self-review
description: Local pre-PR self-review gate for DevDigest. Reviews the current changes with the team's architecture skills — react-frontend-architecture, react-best-practices and next-best-practices on client/src; onion-architecture plus dependency-cruiser on server/src — through parallel read-only reviewer agents, has every CRITICAL verified, and lets a deterministic gate decide; one CRITICAL blocks. Run /pr-self-review [--branch | --staged | <paths>] before committing or opening a PR; the git pre-commit hook runs it headless.
argument-hint: "[--branch | --staged | <paths…>]"
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Agent, Bash(node ${CLAUDE_SKILL_DIR}/scripts/*)
---

# PR self-review

Runs the architecture skills on the files a change touches and blocks on any CRITICAL finding.
You orchestrate, reviewer agents find, and `scripts/gate.mjs` decides. Never decide the verdict yourself.

Arguments: `$ARGUMENTS`

- `--branch` (default): everything the PR would hold, meaning commits since the merge-base with origin/main
  plus staged, unstaged and untracked files.
- `--staged`: only what `git commit` would record.
- `<paths…>`: limit the branch diff to these paths.
- `--manifest <path>`: a headless call from `scripts/hook.sh`. Collection and dependency-cruiser already ran.

## Steps

1. **Collect.** Run `node ${CLAUDE_SKILL_DIR}/scripts/collect.mjs $ARGUMENTS`. It prints JSON with `headless`,
   `mode`, `dir`, `manifest`, `depcruise`, `inScope`, `cached`, `chunks[]` (`id`, `agent`, `skill`, `diff`,
   `files[]` with `path` and `added` line ranges) and `warnings[]`.
   - `inScope: false`: nothing under client/src or server/src to review. Headless: answer
     `{"findings": []}`. Interactive: say so and stop.
   - `cached: true` (interactive): run `node ${CLAUDE_SKILL_DIR}/scripts/gate.mjs --report <dir>`, show its
     output and stop.
2. **dependency-cruiser.** Interactive only (headless already ran it):
   `node ${CLAUDE_SKILL_DIR}/scripts/depcruise.mjs --manifest <manifest>`.
3. **Review.** Launch one agent per chunk, with the chunk's `agent` as the subagent type, **all in a single
   message** so they run in parallel. Fill in this prompt for each:

   ```
   Review this change for pr-self-review.
   Skill: <skill>
   Diff file (read it first): <diff>
   Changed files and added line ranges (new-file line numbers):
   - <path>: <added>
   Severity map: ${CLAUDE_SKILL_DIR}/references/severity-map.md
   Diff mode: <mode>
   dependency-cruiser result: <depcruise>        (onion-architecture chunks only)
   Return only the JSON object described in your instructions.
   ```

   For `staged` mode add: "The diff is the truth: if a working copy differs from the diff, judge the diff."
   Do not paste file contents into prompts. The agent reads the diff file itself; it shows new-file line
   numbers in the left column, which the agents use for `line`.
4. **Gather.** Wait until **every** reviewer has returned. If they run in the background, wait for all their
   results before going on. Each agent ends with `{"findings": [...]}` in a json block. Parse it. If an answer
   is not valid JSON, ask that agent once for the JSON only; if it fails again, add the chunk id to your notes
   and go on. Set `"verified": false` on every finding. Never edit, drop, merge or invent findings.
5. **Verify.** Interactive only. Headless runs skip this step because `hook.sh` runs `pr-review-verifier` as
   its own session. If any finding is CRITICAL, this step is mandatory: launch `pr-review-verifier` once with
   all CRITICAL findings as a JSON list (`index` = position in that list), the manifest path and the severity
   map path, and wait for its verdicts before step 6. Apply each verdict:
   - confirmed: set `verified: true`;
   - refuted: keep `verified: false` and put its note in `verifierNote`.

   Do not change severities yourself. `gate.mjs` downgrades every CRITICAL that is not verified.
6. **Hand over.**
   - **Headless** (`headless: true`): your final answer is exactly `{"findings": [...]}` with every finding
     from step 4, all with `verified: false`. No prose.
   - **Interactive**: pass the findings to the gate through a quoted heredoc and show its output verbatim:

     ```
     node ${CLAUDE_SKILL_DIR}/scripts/gate.mjs --manifest <manifest> --llm-stdin <<'PRSR_JSON'
     {"findings": [...]}
     PRSR_JSON
     ```

     Then point to `report.md` and offer to help fix the CRITICAL findings. Change code only if the user asks.

## Rules

- Read-only. No edits, no commits, no git commands that change state.
- Findings come only from the reviewer agents and from dependency-cruiser through the scripts.
- One agent per chunk, all chunks in parallel. Do not review files yourself to "save time".

## How the gate decides

`gate.mjs` checks every finding against the manifest. It drops a finding whose file is outside the diff or
not routed to that skill, or that has no rule ID. It downgrades a CRITICAL to WARNING when the finding is
unverified (LLM), is not on an added line, or quotes text that is not at that line. It dedupes
`file:line:rule` and writes `report.md` and `report.json` to `<dir>`. Any remaining CRITICAL blocks
(exit 1). Routing and severities are in [references/severity-map.md](references/severity-map.md).

| Variable | Effect |
|---|---|
| `PR_SELF_REVIEW_MODE=warn` | Report and log, never block (rollout mode) |
| `PR_SELF_REVIEW_STRICT=1` | Block when the LLM review cannot run (no `claude`, no login, budget, timeout) |
| `PR_SELF_REVIEW_LLM=off` | Hook runs dependency-cruiser only |
| `PR_SELF_REVIEW_BUDGET_USD` | Cost cap per headless run (default 3) |
| `PR_SELF_REVIEW_MODEL` | Model for the headless orchestrator session |
| `PR_SELF_REVIEW_TIMEOUT` | Seconds before the headless run is killed (default 900) |

## Files

- `references/severity-map.md`: rule IDs and when each may be CRITICAL. Read by every agent.
- `references/findings.schema.json` and `verdicts.schema.json`: the contracts for reviewers and the verifier,
  also passed to `claude -p --json-schema`.
- `scripts/collect.mjs`, `depcruise.mjs`, `gate.mjs`, `lib.mjs`, `io.mjs`, tested by `*.test.mjs`.
- `scripts/hook.sh`: the git hook path (collect → cache → dependency-cruiser fail-fast → `claude -p` reviewers
  → `claude -p --agent pr-review-verifier` → gate).
  Installed by `scripts/install-hooks.sh` at the repo root through `.githooks/pre-commit`.
- Agents: `.claude/agents/pr-review-{frontend-arch,react,next,onion,verifier}.md`.
