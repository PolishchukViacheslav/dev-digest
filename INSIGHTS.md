# Insights — cross-package

Append-only knowledge from past sessions, written by the `engineering-insights` skill. Read before working here.
Entry: `- YYYY-MM-DD — <finding> → <what to do> (path/to/file.ts:LINE)`
Humans prune monthly: drop stale entries, promote repeated ones into CLAUDE.md Gotchas.

## What Works
<!-- Approaches and solutions proven to work in this module -->
- 2026-11-29 — LLM reviewers cite wrong line numbers when they count lines in a raw unified diff (a real R6 finding landed 6 lines off) and sometimes return HTML-escaped quotes (`=&gt;` for `=>`) → give reviewers the diff annotated with new-file line numbers, and entity-decode quotes before grounding them against the file (.claude/skills/pr-self-review/scripts/lib.mjs:121, :253)
- 2026-11-30 — verify a branch that adds a migration without touching the shared dev DB (auto mode refuses `db:migrate` on it): `CREATE DATABASE devdigest_l03` in the same container, run the worktree server with `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_l03 API_PORT=3101` → `pnpm db:migrate && pnpm db:seed`, import repos with `POST /repos {url}`, and point a client at it (`NEXT_PUBLIC_API_BASE=http://localhost:3101 next dev -p 3100`). Driving that app with a headless-Chrome CDP screencast caught two runtime crashes that typecheck and tests missed (server/src/platform/config.ts:16)
- 2026-12-06 — spec-creator, briefed only with requirements, wrote 58 (Project Context) and 52 (PR Brief) EARS criteria in its first drafts, with process items (agent-written spec, cross-model note, PR + video) mixed in; a second round consolidated them to 30 / 31 (≈ 10 min and ≈ $4 per spec) → put the budget in the first brief: ≤ 30 ACs, ≤ 18 P1, process items in a separate Delivery checks list (specs/2026-12-06-pr-brief.md, docs/retros/2026-12-06-project-context-pr-brief.md)

## What Doesn't Work
<!-- Dead ends and antipatterns: what was tried, why it failed, what to do instead (highest value) -->
- 2026-11-29 — relying on a headless `claude -p --json-schema` orchestrator to run a mandatory step: it launched the 4 reviewer agents, then skipped the verifier and returned the schema JSON noting "verifier did not run" → run every step a gate depends on as its own `claude -p --agent <name>` session from the shell script, and never let an unverified CRITICAL block (.claude/skills/pr-self-review/scripts/hook.sh:84)
- 2026-12-06 — two implementer subagents running in parallel in the shared checkout both ran `git stash` / `git stash pop` (to compare `arch:check`, to undo a Biome run) although the brief said "NO git write operations": for a while the other agent's tracked edits were gone from the tree and the dev servers ran HEAD code; one stash was still listed when the agent reported done → name `git stash`, `git checkout -- <file>` and `biome --write` on wide globs as forbidden in parallel briefs, give each agent `isolation: "worktree"` when they must compare against HEAD, and check `git stash list` + `git status` after every parallel run before committing (.claude/agents/implementer.md:1)
- 2026-12-06 — live API calls while implementers are editing `server/src/**`: the dev API runs under `tsx watch` and restarts mid-request, so a POST came back `RemoteDisconnected` with no status → make live checks (curl, brief generation, review runs) between waves, after `git status` shows the wave's server files settled (scripts/dev.sh:98)

## Codebase Patterns
<!-- Non-obvious conventions, hidden dependencies between files, architecture decisions and their reason -->
- 2026-11-22 — the PR body goes into the reviewer prompt as context (up to 4000 chars) → a reviewer-fixture PR with planted bugs must have a neutral feature description; never name the planted defects in it, and keep the answer key outside the repo (reviewer-core/src/prompt.ts:99)
- 2026-11-30 — extends the 2026-11-22 PR-body entry: linked skill bodies also reach the reviewer prompt (`## Skills / rules`), so skill good/bad examples that reuse the experiment PR's exact routes/fields hand the with-skills run the answer key and inflate the with/without comparison → write skill examples on a different resource than the fixture PR (docs/agent-prompts/skills/api-contract/breaking-change.md:11, reviewer-core/src/prompt.ts:109)
- 2026-12-06 — changing a reviewer-core public type (`PromptParts.specs`: `string[]` → `{ path, content }[]`) passed reviewer-core tests, reviewer-core typecheck and `pnpm --dir server typecheck`, yet broke two server tests at runtime: server `tsconfig` only includes `src/**`, and `server/test/*` call `assemblePrompt` directly → after any reviewer-core or `vendor/shared` change run `pnpm --dir server exec vitest run --exclude '**/*.it.test.ts'`, not just the typechecks (server/tsconfig.json:28, server/test/prompt-callers.test.ts:20)
- 2026-12-13 — mcp-server cannot import `@devdigest/shared` (own install, zod 4), so its tool outputs drift from the contracts silently: `get_blast_radius` renamed BlastRadius fields (`symbols`, `at`, `endpoints`, `no_callers`) while the route already matched the contract, and a reviewer flagged it as "the route ignores the contract" → MCP tools keep the shared contract's field names (`changed_symbols`, `downstream[].callers{name,file,line}`, `endpoints_affected`) and only ADD fields, and `api/types.ts` mirrors the contract (mcp-server/src/core/blast.ts:20)

## Tool & Library Notes
<!-- Dependency/tool/env quirks and measured facts (timings, limits, sizes) -->
- 2026-11-22 — a fresh `git worktree` typechecks without reinstalling if you symlink `server/`, `client/` and `reviewer-core/node_modules` from the main checkout. The `node_modules/` ignore pattern only matches directories, so the symlinks show up as untracked → stage explicit paths in a worktree, never `git add .` (.gitignore:1)
- 2026-11-29 — `claude -p --agent <name> --json-schema …` returns no `structured_output` when the agent's frontmatter restricts `tools:`; the JSON comes back as a fenced block in `result` (Claude Code 2.1.326) → read `structured_output` first, then fall back to the JSON block in `result` (.claude/skills/pr-self-review/scripts/lib.mjs:379)
- 2026-11-29 — with `server/node_modules` symlinked into a worktree (entry above), dependency-cruiser resolves npm imports to `../../../../server/node_modules/…`, so baseline entries for npm edges stop matching and `--ignore-known` reports legacy edges (drizzle-orm in pulls/routes.ts) as new errors. The onion PostToolUse hook also did not block a new R2 violation written under `.claude/worktrees/`, probably because its root resolves to the main checkout via `$CLAUDE_PROJECT_DIR` → trust depcruise baseline results only in the main checkout or with a real install (.claude/hooks/onion-arch-check.sh:10)
- 2026-11-29 — measured: one headless pr-self-review run on a 3-file diff (Sonnet orchestrator and 4 reviewers, Opus verifier) took 80–144 s and $0.43–0.75; dependency-cruiser alone < 1 s → use these numbers for the pre-commit vs pre-push decision (move the LLM part to pre-push if the team median passes ~2 min) (.claude/skills/pr-self-review/scripts/hook.sh:84)
- 2026-11-30 — zsh traps when scripting git in Bash calls (the shell here is zsh): a loop variable named `path` is tied to `$PATH` and breaks every later command (`command not found: curl`); `git show $U:server/x.ts` is parsed as a `:s` history modifier on `$U` (write `"${U}:server/x.ts"`); `set -- $IDS` does not word-split an unquoted variable → use other names (`key`, `fname`), brace the variable before `:`, and do multi-step HTTP checks in a `python3 -I -` heredoc
- 2026-12-06 — `claude -p "/context" --mcp-config <file> --strict-mcp-config` prints the full context table headless, and `claude -p "/context" --resume <session_id>` shows what a finished session ended up loading (e.g. the one MCP schema Tool Search pulled in). `ENABLE_TOOL_SEARCH=false` also loads Claude Code's own deferred built-ins (System tools 15.2k → 41k), so compare the MCP rows, not the totals → script MCP token audits instead of asking for an interactive /context (mcp-server/scripts/token-audit.sh:19)
- 2026-12-06 — the v2 MCP client (`@modelcontextprotocol/client` 2.4.0) aborts `callTool` after 60 s by default (SdkError REQUEST_TIMEOUT), while a review through `run_agent_on_pr` takes 44–110 s → a long tool sends `notifications/progress` when the request carries `ctx.mcpReq._meta?.progressToken` (via `ctx.mcpReq.notify`), and callers pass `{ timeout, resetTimeoutOnProgress: true }` (mcp-server/src/tools/run-agent-on-pr.ts:50, mcp-server/scripts/call.ts:33)
- 2026-12-06 — Claude Code session journals: subagents (also nested ones) write `~/.claude/projects/<slug>/<session>/subagents/agent-<id>.jsonl` with a sibling `.meta.json` (`agentType`, `description`, `spawnDepth`), and every record of one assistant message repeats the same `message.usage` (one record per content block); summing per record gave 342 M cache-read tokens instead of 152 M, and the parent's own usage leaves subagents out → count usage once per `message.id` across all journals (.claude/skills/workflow-retro/scripts/analyze_journals.py:19)
- 2026-12-06 — a `.claude/agents/<name>.md` written during a session is usable as `subagent_type` in that same session (spec-creator and implementation-planner worked right after they were created; the renamed `planner` disappeared from the list) → no restart needed after adding or renaming an agent; check the agent list in the next system message (.claude/agents/spec-creator.md:1)

## Recurring Errors & Fixes
<!-- Exact error → root cause → fix -->

## Session Notes
<!-- One line per session that added entries: date — task — entries -->
- 2026-11-22 — severity-testing reviewer fixture PR — 2 entries
- 2026-11-29 — pr-self-review skill (gate, hook, agents) — 5 entries
- 2026-11-30 — L03 (Smart Diff + Intent Layer) verification and demo — 1 entry
- 2026-11-30 — L02 homework (conventions extractor, API contract reviewer skills) — 2 entries
- 2026-12-06 — L04 devdigest-mcp lab + Blast Radius homework — 2 entries
- 2026-12-06 — L04 Blast Radius Tree/Graph + Prior PRs with parallel implementers — 1 entry
- 2026-12-06 — SDD pipeline + Project Context + PR Brief (multi-agent run-plan) — 5 entries
- 2026-12-13 — devdigest-mcp tool shapes aligned with shared contracts after review — 1 entry

## Open Questions
<!-- Unresolved findings; answer later with a new dated entry that references the question -->
