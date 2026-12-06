# L04 — devdigest-mcp (lab) + Blast Radius (homework)

Status: done (lab + homework P1–P3 without the stretch items) · Branch: `L04-msp-hybrid-patterns`

DevDigest gets a second entry point besides the browser: a local MCP server that Claude Code (or any MCP
client) starts over stdio. The server is a thin adapter over the Fastify API; it holds no review logic.
The homework then fills the Blast Radius gap: a read-only map of what else a PR can affect, computed from the
existing repo-intel index, shown on the PR Overview tab and returned by the same MCP server.

## Acceptance criteria

### Lab — devdigest-mcp

| ID | Criterion | How it is verified |
|---|---|---|
| L1 | `mcp-server/` is a standalone TypeScript package (stdio). It starts only with its own command; `scripts/dev.sh` does not start it. stdout carries JSON-RPC only, logs go to stderr. | `pnpm start` in `mcp-server/`; `dev.sh` unchanged |
| L2 | Exactly five tools: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius` (a declared stub in the lab). No `list_prs` / `list_repos` (gh and GitHub MCP cover them). | Inspector `tools/list` |
| L3 | Every description says when to call the tool, which arguments to pass (formats of the important ones) and what comes back, with the search keywords first. Input schemas are flat. Each tool declares an `outputSchema` and returns `structuredContent` with only what the next step needs (no raw logs, prompts or full API payloads). | Inspector + unit tests |
| L4 | Annotations: read tools `readOnlyHint: true`; `run_agent_on_pr` is not read-only and not destructive. The real limit is in code: the HTTP client allows only the GET endpoints the tools need plus `POST /pulls/:id/review`. | unit test on the client allowlist |
| L5 | Errors explain the cause and the next step: unknown repo, agent or PR → `isError` with the valid values or the tool to call next. | unit tests + Inspector |
| L6 | Server `instructions` (1–2 sentences) say which tasks DevDigest tools are for — the main signal for Tool Search. | Inspector `initialize` |
| L7 | MCP Inspector sees all five tools with correct schemas. | `npx @modelcontextprotocol/inspector --cli … --method tools/list` |
| L8 | Claude Code connects through the project `.mcp.json` and, for "review PR #3 in ai-agentic-engineering-neo/dev-digest with Security Reviewer — any critical findings?", runs `list_agents → run_agent_on_pr → get_findings` and answers from real DevDigest findings. | `claude -p` transcript |
| L9 | A PR outside the latest synced page (e.g. #3) can be resolved by number: the API imports one PR from GitHub on demand. | server unit test + live call |
| L10 | Token audit: `/context` numbers for baseline, +devdigest-mcp, +full GitHub MCP (Tool Search off), GitHub MCP limited to `repos,pull_requests` + read-only, Tool Search back on. GitHub MCP runs read-only in the demo. | `docs/mcp-token-audit.md` |
| L11 | Unit tests cover PR/agent resolution, findings shaping and error hints; `typecheck` passes. | `pnpm test`, `pnpm typecheck` |
| L12 | README: from a clean clone to a test call (deps, env, start command, Inspector, Claude Code). | review |

### Homework — Blast Radius

P1 (blocks submission)

| ID | Criterion |
|---|---|
| H1 | The PR Overview tab has a **Blast radius** block. |
| H2 | A summary on top: changed symbols, their callers, affected endpoints and crons. |
| H3 | Under each changed symbol: its callers as `file:line`, and below them the endpoints that depend on it. |
| H4 | On a test PR that changes a shared helper the map shows ≥ 2 real callers and ≥ 1 HTTP endpoint. |
| H5 | `file:line` opens exactly that line on GitHub. |
| H6 | No callers → a clear message instead of an empty box. Incomplete index → a separate badge with the reason. |
| H7 | `get_blast_radius` in devdigest-mcp returns the same map as the block (it calls the same route). |
| H8 | Open PR with a description and a 1–3 min demo video (done by the user). |

P2 (mentor comments, targeted in full)

- P2.1 Logs show a read of the ready index, no AST / import-graph rebuild.
- P2.2 The route response is validated by the `BlastRadius` contract.
- P2.3 Mapping the flat `callers` list into grouped `downstream` is unit-tested.
- P2.4 No LLM call in the main path.
- P2.5 The file that declares a symbol is not listed among its own callers.
- P2.6 Limits (20 callers per symbol, BFS depth 2) come from `repo-intel/constants.ts`, not from the component.
- P2.7 `degraded` and `reason` reach the UI.
- P2.8 `get_blast_radius` follows the lab rules (description, schema, compact output, useful error, `readOnlyHint: true`).
- P2.9 The PR description says which subagent did what (facts are logged in the progress tracker).

P3 (wishes) — planned: collapsible symbol tree, crons shown apart from endpoints, symbols sorted by rank,
a resync button next to the incomplete-index badge, all labels from `messages/en/blast.json`.
Stretch if time allows: Tree / Graph toggle, "Prior PRs touching these files".

## Delivery — one verified step per commit

| # | Step | Criteria |
|---|---|---|
| 1 | This plan and acceptance criteria | — |
| 2 | Scaffold `mcp-server/`: stdio entry, config, stderr logger, allowlisted HTTP client, server instructions | L1, L4, L6 |
| 3 | API: import one PR by number | L9 |
| 4 | Tools `list_agents`, `get_conventions` + tests | L2, L3, L5, L11 |
| 5 | Tools `run_agent_on_pr`, `get_findings` + tests | L2, L3, L4, L5, L11 |
| 6 | `get_blast_radius` stub, Inspector check, README, project `.mcp.json` | L2, L7, L12 |
| 7 | Claude Code scenario + token audit, GitHub MCP read-only | L8, L10 |
| 8 | Blast Radius development plan (planner subagent) | — |
| 9–14 | Blast Radius slices: contract, server mapping + route, client hook + block, P3 polish, MCP tool | H1–H7, P2, P3 |
| 15 | Fixes from architecture-reviewer ∥ plan-verifier | all |
| 16 | Insights | — |

The homework is built through the L03 pipeline: planner → implementer → (architecture-reviewer ∥ plan-verifier).
