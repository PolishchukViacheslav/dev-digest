# mcp-server — devdigest-mcp (local stdio MCP server)

## Commands (pnpm)
- `pnpm test` · `pnpm typecheck` · `pnpm start` (stdio, waits for a client)
- `pnpm call [tool] ['<json args>']` — start the server over stdio and call a tool (no args: tools/list summary)
- `pnpm inspect` (Inspector UI) · `./scripts/token-audit.sh` from the repo root (`/context` per MCP config)

## Rules
- A thin adapter over the DevDigest HTTP API. Never import `../server` (or reviewer-core) code; review logic and
  data stay in the API. Response types the tools read live in `src/api/types.ts`.
- Every HTTP call goes through `src/api/client.ts`, and its `ALLOWED_ROUTES` is the permission boundary — add a
  route there (and to `test/client.test.ts`) before a tool may use it. Annotations are hints, not security.
- stdout is the JSON-RPC channel: log through `src/log.ts` (stderr) only, never `console.log`.
- Started on demand by MCP clients (`/.mcp.json`), never by `scripts/dev.sh`.
- Tools stay task-shaped (finished result per call, flat input schema, `outputSchema`, compact `structuredContent`,
  errors that name the next step). Wrap handlers in `guarded()`; turn caller mistakes into `ToolInputError`.

## Gotchas
- Separate install with zod 4 and the v2 MCP SDK (`@modelcontextprotocol/server`); server/client use zod 3.
- Two allowed GETs write as a side effect (PR import by number, PR detail sync) — see the comment in `api/client.ts`.
- Run `pnpm call` / Inspector with the API up on :3001 (`./scripts/dev.sh`).

## Docs
- Tools, setup from a clean clone, Claude Code, GitHub MCP read-only → `README.md` · token numbers → `token-audit.md`
