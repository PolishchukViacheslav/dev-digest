# devdigest-mcp

A local MCP server that gives Claude Code (or any MCP client) a second entry point into DevDigest besides the
browser: list the reviewer agents, run a review on a PR, read its findings, read repo conventions and get a PR's
blast radius.

It is a thin adapter over the DevDigest HTTP API (`server/`, :3001). It holds no review logic, never imports
server code, and talks stdio only. It is **not** started by `scripts/dev.sh`: the MCP client starts it on demand.

Built on the v2 MCP TypeScript SDK (`@modelcontextprotocol/server`, spec 2026-07-28); the legacy `initialize`
handshake is still accepted, so older clients work too.

## Tools

| Tool | Use it to | Input | Returns | Annotations |
|---|---|---|---|---|
| `list_agents` | pick a reviewer | — | name, id, short description, model, enabled | read-only |
| `run_agent_on_pr` | review a PR and wait for it (10 s – 2 min) | `repo` owner/name, `pr` number, `agent` name or id | run_id, verdict, score, total_findings, counts, findings (severity, title, file, start_line, end_line, rationale, suggestion) | not read-only, not destructive |
| `get_findings` | read a finished review | `repo`, `pr`, plus `run_id` or `agent`; `min_severity`, `limit`, `all_runs` | `reviews[]` (latest only, or every run with `all_runs`), each with verdict, score, summary, total_findings, counts and findings in the same shape as `run_agent_on_pr` | read-only |
| `get_conventions` | read the rules reviewers enforce in a repo | `repo`, `include_pending` | rules with category and evidence `file:lines` | read-only |
| `get_blast_radius` | see what else a PR can affect | `repo`, `pr` | the shared `BlastRadius` contract (`changed_symbols`, `downstream[]` with callers `{name, file, line}` + GitHub link, `endpoints_affected`, `crons_affected`, `summary`) plus counts, degraded + reason | read-only |

Typical flow: `list_agents → run_agent_on_pr` (the findings come back in the same call); `get_findings` reads earlier reviews. `list_prs` / `list_repos` are deliberately absent:
`gh` and the GitHub MCP already cover them.

Every miss is a tool error that says what to do next: an unknown repo lists the imported repos, an unknown agent
lists the agents, a missing PR number points to `gh pr list`, no review yet says to call `run_agent_on_pr`.

## Permissions

- The real boundary is `src/api/client.ts`: requests must match `ALLOWED_ROUTES` — the read routes the tools use
  plus `POST /pulls/:id/review`. Agents, settings, repos and findings cannot be changed through this server.
- Annotations (`readOnlyHint` etc.) are hints for the client, not a security control.
- The server reads no secrets: the API owns the GitHub token and LLM keys. Running a review sends the PR diff to
  the agent's LLM provider and costs money — that is why `run_agent_on_pr` is not read-only.
- The DevDigest API has no auth in local mode; anything on this machine that can reach :3001 can call it.
  localhost is not a security boundary.

## From a clean clone

1. Start DevDigest: `./scripts/dev.sh` (Docker running). Import a repo in the UI so there is something to review.
   Reviews need the provider key of the agents (seeded agents use OpenRouter: `OPENROUTER_API_KEY` in `server/.env`).
2. Install: `cd mcp-server && pnpm install` (Node ≥ 22).
3. Check: `pnpm typecheck && pnpm test`.
4. Run it alone (waits for a client on stdio, logs to stderr): `pnpm start`.

| Env var | Default | Meaning |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://localhost:3001` | DevDigest API base URL |
| `DEVDIGEST_RUN_TIMEOUT_MS` | `300000` | how long `run_agent_on_pr` waits before answering "still running" |
| `DEVDIGEST_POLL_INTERVAL_MS` | `2000` | run status poll interval |
| `DEVDIGEST_REQUEST_TIMEOUT_MS` | `60000` | per API request |
| `DEVDIGEST_MCP_DEBUG` | unset | debug logs on stderr |

### MCP Inspector

- UI: `pnpm inspect`
- CLI: `npx -y @modelcontextprotocol/inspector@2.18.0 --cli node_modules/.bin/tsx src/index.ts --method tools/list`
- Quick calls without a client UI: `pnpm call` (tools/list summary), `pnpm call list_agents`,
  `pnpm call get_findings '{"repo":"ai-agentic-engineering-neo/dev-digest","pr":3,"agent":"Security Reviewer"}'`

### Claude Code

The repo root has a project `.mcp.json` that starts this server (`pnpm --silent --dir mcp-server start`).

1. Run `claude` in the repo root and approve the `devdigest` server when asked (or later in `/mcp`).
2. `/mcp` shows `devdigest` with 5 tools; `/context` shows their cost (see the token audit).
3. Try: *"Review PR #3 in ai-agentic-engineering-neo/dev-digest with the Security Reviewer agent and tell me whether
   there are critical findings."* Claude Code runs `list_agents → run_agent_on_pr` and answers from
   DevDigest's findings.
4. *"Show the blast radius of PR #9 in PolishchukViacheslav/dev-digest"* → `get_blast_radius`, the same map as the
   Blast radius block on the PR's Overview tab.

Headless, without the approval prompt: `claude -p "<prompt>" --mcp-config .mcp.json --strict-mcp-config
--allowedTools "mcp__devdigest__list_agents,mcp__devdigest__run_agent_on_pr,mcp__devdigest__get_findings"`.

### GitHub MCP, read-only

For the demo GitHub MCP runs with only the toolsets it needs and without write tools:
`audit/devdigest-github-readonly.mcp.json` (`GITHUB_TOOLSETS=repos,pull_requests`, `GITHUB_READ_ONLY=1`, token from
`GITHUB_PERSONAL_ACCESS_TOKEN`, e.g. `export GITHUB_PERSONAL_ACCESS_TOKEN=$(gh auth token)`).

## Token audit

`./scripts/token-audit.sh` measures `/context` with and without devdigest-mcp, the full and the limited GitHub MCP,
and Tool Search on/off. Results and conclusions: [token-audit.md](token-audit.md).

## Known limitations

- Nullable fields in output schemas are emitted as `type: ["string", "null"]`. That is valid JSON Schema, but
  Inspector's portability check warns that single-`type` dialects (e.g. Gemini function declarations) may reject it.
- `run_agent_on_pr` reports the reviewer's own failures as they are. With `deepseek/deepseek-v4-flash` the Security
  Reviewer intermittently fails on large diffs (e.g. PR #3, 19 files) with "OpenRouter structured output failed schema
  validation for Review"; a retry usually succeeds.
