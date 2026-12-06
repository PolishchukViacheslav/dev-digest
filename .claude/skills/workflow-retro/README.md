# workflow-retro

Team-owned skill (ours, not vendored, so not in `skills-lock.json`). A retrospective for a multi-agent run that
already finished: cost and timing per agent, launch order and parallelism, duplicated context, what each agent
found hard, and concrete proposals. One row per retro goes to `docs/retros/ledger.md`.

**Current version: 1.0.0** (see [Changelog](#changelog))

This file is for people who maintain the skill. **The agent never reads it.** Claude Code loads `SKILL.md`
when someone types `/workflow-retro`. Anything the agent must know goes there, never here.

## Manual only

`disable-model-invocation: true` keeps Claude from starting it on its own, and nothing else starts it:
no hook, no `Stop`/`SubagentStop` event, no `settings.json` entry, no call from another skill. `/run-plan`
ends by *suggesting* it. A retro costs tokens, so a person decides when a run is worth one. Do not add an
automatic trigger.

## How it works

```
/workflow-retro [deep] [session:<id>] [label:…] [prices:<file>] [no-ledger]
  ├─ scope: which run, which agents (asks if the conversation holds several)
  ├─ collect
  │    ├─ in-context: Agent calls, <usage> blocks, reports, retries, user corrections
  │    └─ deep: scripts/analyze_journals.py --json  → exact per-agent numbers from the journals
  ├─ analyse: cost · process · per-agent hard/easy · duplicated context · misses
  ├─ propose: ≤ 5 actions, each with target, change, expected effect
  └─ report in chat + one row appended to docs/retros/ledger.md (unless no-ledger)
```

### Why `deep` exists

What the main session sees is not what the run cost:

- An Agent result's `<usage>` holds `subagent_tokens`, `tool_uses` and `duration_ms`. `subagent_tokens` is
  about the agent's **final context size**: the planner in session `709ec884` showed 241k there, while its
  journal sums to 91k output and 8.8M cache-read tokens over 59 turns.
- The main session's own usage is not visible to the model at all.
- Agents spawned by a subagent report only to that subagent.

## Journal layout (Claude Code 2.1.x, checked 2026-12-06)

```
~/.claude/projects/<slug>/                       <slug> = project path, every non-alphanumeric char → "-"
├── <session>.jsonl                              main session
└── <session>/
    ├── subagents/agent-<id>.jsonl               one per subagent, flat for every depth
    ├── subagents/agent-<id>.meta.json           agentType, description, toolUseId, spawnDepth, finished
    └── tool-results/…                           large tool outputs (not read)
```

`$CLAUDE_CONFIG_DIR` replaces `~/.claude` when set. Worktree sessions get their own `<slug>`.

Records the script uses:

| Record | Fields | Note |
|---|---|---|
| `type: assistant` | `message.id`, `message.model`, `message.usage`, `message.content[].tool_use` (`id`, `name`, `input`), `timestamp`, `cwd` | One record **per content block**; all records of one `message.id` repeat the same usage |
| `message.usage` | `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` | |
| `type: user` | `message.content[].tool_result.is_error`, `timestamp` | tool errors |
| `type: api-request-blob` | `message` | Echo of earlier messages, tool_use blocks included: **skip** |
| `type: cost-state` | `totalCostUSD`, `modelUsage.<model>.{…, costUSD}` | Snapshot written when a session suspends; includes subagents but not later work |
| subagent records | `agentId`, `isSidechain: true` | `meta.json.toolUseId` = the Agent `tool_use.id` in the parent's journal |

Counting usage once per `message.id` matters: summing every record gave 342M cache-read tokens and 1,034 tool
calls for session `709ec884`, against 152M and 599 when deduplicated. The deduplicated sonnet totals match
Claude Code's own `cost-state` snapshot exactly, and opus within 0.5% (messages in flight at snapshot time).

## The script

`scripts/analyze_journals.py`, python3 stdlib only, read-only.

```
python3 .claude/skills/workflow-retro/scripts/analyze_journals.py               # newest session of this project
python3 … --session 709ec884                                                     # uuid, prefix, or path
python3 … --session 709ec884 --json                                              # for the skill
python3 … --prices prices.json                                                   # adds the cost column
python3 … --list                                                                 # sessions, newest first
```

Output: per agent (main first, then subagents by start time, nested ones indented) model, turns (API
messages), tool calls, tool errors, input, output, cache read, cache write, cache hit, first and last
timestamp, duration and active time (gaps over `--idle-gap`, default 600 s, dropped); totals; tool calls by
name; subagent waves (agents whose intervals overlap) with parallelism (sum of spans ÷ busy time) and peak
concurrency; files read by two or more agents and files one agent read three or more times.

What it never prints: message text, prompts, tool inputs (Bash commands included) or tool output. It does
print agent descriptions (the short label passed to the Agent call, cut to 60 characters) and file paths.
Reads are counted from the Read tool and, by a conservative parse, from `cat`/`head`/`tail`/`sed`/`nl` in
Bash commands, since agents here read most files through Bash.

Measured on this repo: 14 MB session with 9 subagents in 0.25 s; 56 MB with 19 subagents in 0.8 s.

## Changing the skill

1. **Claude Code changes the journal format.** Re-check the table above with a few lines of python on a new
   session (record `type`s, `message.usage` keys, whether records are still one per content block), fix
   `ingest()` and update the table and the date.
2. **New ledger column.** Change `docs/retros/ledger.md` header, the "Ledger row" section in `SKILL.md` and
   the column note in the ledger together. Old rows stay as they are; write `-` in the new column for them
   only if the table would break otherwise.
3. **Check** (below), bump the version, add a changelog entry.

### Versioning

| Bump | When |
|---|---|
| MAJOR | Ledger columns change meaning or order; the skill starts writing anywhere else |
| MINOR | New metric, new argument, new script flag or output field |
| PATCH | Wording, a parser fix that keeps the output shape |

## Checking

No eval suite. By hand:

```
python3 .claude/skills/workflow-retro/scripts/analyze_journals.py --session 709ec884-6532-464c-893a-fe0557484138
python3 .claude/skills/workflow-retro/scripts/analyze_journals.py --session 709ec884-6532-464c-893a-fe0557484138 --json
python3 .claude/skills/workflow-retro/scripts/analyze_journals.py            # newest session
```

Both must exit 0. For `709ec884` (as of 2026-12-06; resuming that session moves them) the totals are 10 agents, 510 turns, 599 tool calls, in 1,074, out 605,054,
cache read 152,413,403, cache write 1,932,448, parallelism ×1.24, peak 2. Then run `/workflow-retro` after a
real run and confirm one ledger row was appended and nothing else changed (`git status`).

## Changelog

Newest first. Each entry: version, date (YYYY-MM-DD), then Added / Changed / Removed / Fixed.

### 1.0.0 — 2026-12-06

**Added**
- `SKILL.md`: manual-only retro with in-context and `deep` modes, report format, ledger row, price table.
- `scripts/analyze_journals.py`: per-agent tokens, tool calls by name, tool errors, timings, waves and
  parallelism, duplicated reads, Claude Code cost-state snapshot, optional price table.
- `docs/retros/ledger.md` with an empty table.
