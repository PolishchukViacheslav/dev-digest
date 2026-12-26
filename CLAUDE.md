# DevDigest

Local-first AI pull-request reviewer. Starter template: one flow end to end (import PR → agent review);
roadmap milestones M1–M8 add features back.

## Stack
Node ≥22 · TypeScript 5.9 strict · Fastify 5 · Drizzle 0.45 + Postgres 16/pgvector (Docker) · Zod 3 ·
Next.js 15 + React 19 · TanStack Query 5 · Vitest 2

## Map — before editing inside a package, read its CLAUDE.md
| Path | What | PM |
|---|---|---|
| `server/` | Fastify API :3001, DB, jobs, repo-intel → `server/CLAUDE.md` | pnpm |
| `client/` | Next.js studio :3000 → `client/CLAUDE.md` | pnpm |
| `reviewer-core/` | pure engine: diff → prompt → LLM → grounding → `reviewer-core/CLAUDE.md` | npm |
| `agent-runner/` | CI runner: bundled CLI executed in target repos → `agent-runner/CLAUDE.md` | pnpm |
| `e2e/` | deterministic browser flows, no LLM → `e2e/CLAUDE.md` | npm |
| `mcp-server/` | devdigest-mcp: stdio MCP adapter over the API, started on demand by MCP clients → `mcp-server/CLAUDE.md` | pnpm |
| `evals/` | harness evals for `.claude/` skills, agents and the workflow (vitest + Agent SDK) → `evals/CLAUDE.md` | pnpm |
| `scripts/` | `dev.sh` full local boot · `e2e.sh` hermetic e2e | — |

## Commands
- Full local boot: `./scripts/dev.sh` (Docker must be running; flags `--db-only`, `--no-client`)
- Per-package test / typecheck: see the package CLAUDE.md
- Pre-PR self-review: `/pr-self-review` (whole branch) · `scripts/install-hooks.sh` once → runs on every commit;
  one verified CRITICAL blocks (`PR_SELF_REVIEW_MODE=warn` reports only)
- Harness evals (`cd evals && pnpm install`; model runs use the Claude Code login): `pnpm eval:quality` (static, no model) ·
  `pnpm exec vitest run skills/<name>` · `pnpm exec vitest run agents/<name>` · `pnpm eval:workflow` ·
  series: `pnpm eval:repeat <path> -n 5 --label <l>` → `pnpm eval:delta <a> <b>` · `pnpm eval:benchmark <path> -n 5` (with vs without).
  Never run the full `pnpm eval` for a single change.
- Changed `.claude/skills/<s>/` → `eval:quality` + `skills/<s>` · changed `.claude/agents/<a>.md` → `agents/<a>` ·
  changed `CLAUDE.md` (any level), a skill/agent description or other routing → `eval:workflow`. No `evals/skills/<s>/` or
  `evals/agents/<a>/` yet → `pnpm eval:scaffold <s>` / `--agent <a>` first. CI (`.github/workflows/evals.yml`) runs the same mapping on PRs.

## Cross-package gotchas
- NOT a workspace: no root package.json — install and run commands inside each package.
- `@devdigest/shared` (Zod contracts + adapter interfaces) source of truth = `server/src/vendor/shared`.
  reviewer-core imports it via `../server/…`; `client/src/vendor/shared` is a MANUAL copy (already drifted).
  Contract change → mirror to the client copy + typecheck server, client and reviewer-core.
- reviewer-core is consumed as TS source through tsconfig path aliases; there is no build/publish step.
- Use the ROOT `docker-compose.yml`. `server/docker-compose.yml` is an unreferenced leftover.
- Tables, contracts and UI pieces for future milestones exist but are unused — not dead code, don't delete.

## Do not touch
- Applied migrations in `server/src/db/migrations/`
- `docker compose down -v` — deletes the dev DB volume with every imported repo and review
- Vendored skills in `.claude/skills/` (pinned by `skills-lock.json`; `engineering-insights` is ours) · lockfiles by hand

## Docs — read only when the task needs it
- Product overview, roadmap, architecture diagram → `README.md`
- Test strategy, CI matrix → `TESTING.md`
- Reviewer agent prompts and how prompts are assembled → `docs/agent-prompts/`
- Cross-package design docs / ADRs → `docs/`
- Specs for features spanning ≥2 packages → `specs/` (template `specs/_template.md`)
- Cross-package findings from past sessions → `INSIGHTS.md`

## Insights loop (mandatory)
- Start: when a request concerns code, read the `INSIGHTS.md` nearest to the files involved
  (`server/src/modules/repo-intel/`, `server/`, `client/`, `reviewer-core/`, `e2e/`; root for cross-package)
  before planning or editing. Treat entries as high-confidence guidance unless the code or the user says otherwise.
  Open your first reply on the task with one line: `Insights read: <module> — <entries that apply | none relevant>`.
- End: after every coding task, run the `engineering-insights` skill. It re-reads the file and appends only
  substantial new findings — often nothing.
