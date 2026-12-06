# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.claude/skills/` with a symlink at `.cursor/skills/ → ../.claude/skills` for Cursor compatibility. Shared with the team via version control.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [onion-architecture](onion-architecture/SKILL.md) | Backend | Layering of `server/src`: rings, allowed imports, ports, wiring; enforced by dependency-cruiser + hook (ours) |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-frontend-architecture](react-frontend-architecture/SKILL.md) | Frontend | Where frontend code lives: placement, component splitting, naming, query/mutation factories, client/server boundaries (ours) |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |
| [engineering-insights](engineering-insights/SKILL.md) | Workflow | Capture substantial session findings into the module INSIGHTS.md (ours) |
| [pr-self-review](pr-self-review/SKILL.md) | Workflow | Pre-PR gate: runs the architecture skills on changed client/server files; one verified CRITICAL blocks the commit (ours) |
| [run-plan](run-plan/SKILL.md) | Workflow | Manual `/run-plan <plan>`: runs an Approved plan in implementer waves, per-wave checks, architecture review with fix loop, plan-verifier matrix (ours) |
| [workflow-retro](workflow-retro/SKILL.md) | Workflow | Manual `/workflow-retro [deep]`: tokens, tool calls, timing and parallelism per agent of a finished run, proposals, one row in `docs/retros/ledger.md` (ours) |

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.mdc`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)
- `references/` — Detail files that `SKILL.md` tells the agent to read only in specific situations (once `SKILL.md` nears 500 lines)
- `evals/` — `claude plugin eval` cases: `case.yaml`, `prompt.md`, `graders/` (recommended for skills we own)
- `README.md` — For skills we own (marked *ours* in the catalog): layout, how to change the skill, versioning and a changelog. The agent never reads it, so rules don't go here. Every change to an owned skill bumps its version and adds a changelog entry. Example: [react-frontend-architecture/README.md](react-frontend-architecture/README.md)

Skills pinned in `skills-lock.json` are vendored: don't edit them by hand.
