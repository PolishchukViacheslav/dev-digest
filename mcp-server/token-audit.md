# devdigest-mcp — token audit

Measured on 2026-12-06 with Claude Code 2.1.326 (claude-opus-5-5, 1M context), `/context` run headless.
Reproduce from the repo root with `./mcp-server/scripts/token-audit.sh` (needs the API on :3001, Docker for
GitHub MCP and `gh auth login`; the GitHub token goes only into the environment). GitHub MCP is the official
`ghcr.io/github/github-mcp-server` image, v2.3.0. The configs are in `audit/`.

## Schemas at session start

| Configuration | ENABLE_TOOL_SEARCH | Tools | MCP schemas loaded | MCP schemas deferred | Server instructions | Total context |
|---|---|---|---|---|---|---|
| Baseline, no MCP | default (on) | — | 0 | 0 | 0 | 29.1k |
| devdigest-mcp | default (on) | devdigest 5 | 0 | 1.5k | 110 | 29.2k |
| devdigest-mcp | false | devdigest 5 | 1.5k | 0 | 110 | 56.6k |
| devdigest + GitHub MCP, all toolsets | false | devdigest 5, github 94 | **44.6k** | 0 | 1.5k | 101.8k |
| devdigest + GitHub MCP, all toolsets | default (on) | devdigest 5, github 94 | 0 | 44.6k | 1.5k | 30.6k |
| devdigest + GitHub MCP, `repos,pull_requests`, read-only | false | devdigest 5, github 16 | **8.8k** | 0 | 627 | 65.1k |
| devdigest + GitHub MCP, `repos,pull_requests`, read-only | default (on) | devdigest 5, github 16 | 0 | 8.8k | 627 | 29.7k |

The "Total context" column also moves with Claude Code's own built-in tools: with `ENABLE_TOOL_SEARCH=false`
they are loaded too (System tools 15.2k → 41k), so compare the MCP columns, not the totals, across that switch.

Per tool (Tool Search off): `get_findings` 543, `run_agent_on_pr` 359, `get_conventions` 291,
`get_blast_radius` 283, `list_agents` 137 tokens.

## After a real call

Session with devdigest + read-only GitHub MCP and Tool Search on; the agent listed the 5 latest PRs of
`ai-agentic-engineering-neo/dev-digest` through `list_pull_requests`, then `/context` on the same session:

| | Tokens |
|---|---|
| MCP schemas loaded | 646 — only `list_pull_requests`, found by Tool Search |
| MCP schemas still deferred | 8.2k |
| Messages (mostly that tool's response) | 14.3k |

## What it says

- devdigest-mcp costs 1.5k tokens of schemas when loaded and ~0.1k with Tool Search — five task-shaped tools,
  not one per REST endpoint.
- The full GitHub MCP is the expensive part: 94 tools, 44.6k tokens of schemas without Tool Search. Limiting it to
  the two toolsets the demo needs and turning on read-only cuts that to 16 tools and 8.8k, and removes every write
  tool — the deterministic barrier; Tool Search only hides schemas, it does not limit what can be called.
- With Tool Search on, schemas stop mattering at start (deferred) and the cost moves to responses: one PR list
  added ~14k tokens, 20× the schema it needed. That is why the devdigest tools return compact
  `structuredContent` (clipped explanations, no prompts or raw API payloads) instead of passing API responses
  through.
- The demo runs GitHub MCP read-only (`GITHUB_READ_ONLY=1`, `GITHUB_TOOLSETS=repos,pull_requests`).
