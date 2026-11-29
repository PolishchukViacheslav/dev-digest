---
name: onion-architecture
description: Onion Architecture rules for the DevDigest backend (server/src — Fastify 5, Drizzle, Zod) — which ring a file belongs to, which imports are allowed, and where routes, services (use cases), ports, repositories, mappers, adapters, background jobs and transactions go. Use when creating or changing a backend module, endpoint, service, repository, port, adapter or job under server/src; when moving logic between those files; when the "Onion Architecture" hook blocks an edit; and when reviewing backend code or a PR for layering, coupling or dependency direction. Invoke it before writing such code, not after.
---

# Onion Architecture — DevDigest backend

All source dependencies point **inward**. The core (domain + use cases) never knows about Fastify,
Drizzle, Postgres, SDKs or the `Container`; those live in outer rings and plug into **ports the core
owns**. What this buys us here: use cases run in plain Vitest with in-memory fakes (no Docker),
adapters swap through `ContainerOverrides`, and `@devdigest/shared` stays reusable by the client and
reviewer-core.

## Rules — stable IDs, cite them in reviews and findings

| ID | Rule (why) | Sev | Enforced by |
|---|---|---|---|
| **R1** | **Domain is pure.** `domain.ts`/`domain/`, `constants.ts`, `helpers.ts` import no framework, DB, adapter, I/O, `Container` or outer-ring file. *Business rules must be testable and reusable without infrastructure.* | MUST | depcruise |
| **R2** | **Routes are thin.** `routes.ts` = Zod schema → `getContext` → ONE service call → status code. No Drizzle, `db/*`, repositories. *HTTP is a delivery detail; logic in a route can't be reused by jobs or tested without Fastify.* | MUST | depcruise |
| **R3** | **Services depend on ports.** `service.ts` takes a narrow `deps` object (interfaces) in its constructor — not `Container`, not a concrete repository/adapter, no Drizzle/Fastify. *Visible dependencies; fakes in tests.* | MUST | depcruise |
| **R4** | **Persistence only in infrastructure.** `drizzle-orm`, `postgres`, `db/*` are imported only by `repository.ts` / `repository/` / `*.repo.ts` / `mapper.ts`. Stores **return domain/contract types, never `$inferSelect` rows.** *The DB is an outer detail (Palermo); rows leaking inward couple every ring to the schema.* | MUST | depcruise (imports) · review (return types) |
| **R5** | **Transactions:** the use case decides the boundary through a `UnitOfWork` port; infra runs `db.transaction` and hands in tx-bound stores. Inside a tx every query goes through those stores, never the outer `db`. | SHOULD | review |
| **R6** | **Parse at the edge.** Zod validates in the route `schema` and as the first line of every job handler (`Schema.parse(payload)`, never `payload as T`). Inner rings receive typed values and don't re-validate. | MUST | review |
| **R7** | **Outside world behind ports.** GitHub/LLM/git/fs go through interfaces in `vendor/shared/adapters.ts` (or a module `ports.ts`); `adapters/*` never import feature modules — pass config in via constructor. | MUST | depcruise |
| **R8** | **Modules meet at their public surface:** another module's `index.ts` / `types.ts` / `ports.ts`, or `modules/_shared/`. *Internals stay free to change.* | MUST | depcruise |
| **R9** | `platform/` never imports `modules/` — only `platform/container.ts` (composition root) may. | MUST | depcruise |
| **R10** | `vendor/shared` stays portable: no server internals, no Fastify/Drizzle (the client and reviewer-core compile it). | MUST | depcruise |
| **R11** | **Test by ring:** domain → pure unit tests; service → in-memory fake ports (`*.test.ts`, no Docker); store → `*.it.test.ts` on real Postgres. | SHOULD | review |

**Pragmatism.** Not every module needs every ring (Palermo: onion pays off for long-lived, behaviour-rich
code). A small CRUD module may have no `domain.ts` and a one-interface `ports.ts`. What never bends is
the **direction** of imports (R1–R4, R7–R10).

## Rings → files

| Ring | In `modules/<name>/` | Elsewhere | May import |
|---|---|---|---|
| Domain | `domain.ts` or `domain/`, `constants.ts`, `helpers.ts` | `platform/errors.ts` + `@devdigest/shared` contracts (shared kernel) | domain, shared kernel, `zod` |
| Ports | `ports.ts`, `types.ts` | `vendor/shared/adapters.ts`, `modules/_shared/ports.ts` | domain |
| Application | `service.ts`, `*.service.ts`, `application/` | pure `platform/*` utils (grounding, prompt, resilience, …) | domain, ports |
| Driven infra | `repository.ts`, `repository/`, `*.repo.ts`, `mapper.ts`, `infrastructure/` | `adapters/*`, `db/*`, `platform/jobs.ts`, `platform/sse.ts` | inner rings + drivers/SDKs |
| Driving | `routes.ts` | `modules/_shared/context.ts` | wiring, contracts, `_shared` |
| Composition root | `wiring.ts` | `platform/container.ts`, `app.ts`, `modules/index.ts` | anything |

Flat files by role are the default; sub-folders (`domain/`, `application/`, `infrastructure/`) are
fine for big modules (`repo-intel`, `reviews`). Files with other names (`run-executor.ts`,
`diff-loader.ts`, `pipeline/**`) have no role yet — R4 still applies to them; give them a role-named
home when you touch them.

## Where does it go?

- Rule, invariant, calculation, parsing of a value — no I/O → **domain** (e.g. `parseRepoUrl` in `repos/helpers.ts`, `deriveReviewStatus` in `pulls/status.ts`).
- "Load → decide → persist → enqueue" orchestration, transaction boundary → **service.ts**.
- A query or Drizzle call → method on a store in **repository.ts**, declared as an interface in **ports.ts**.
- Row ↔ DTO conversion → **mapper.ts** (used only by the store).
- Status codes, request schema, reply shape → **routes.ts**.
- GitHub / LLM / git / filesystem call → **adapter behind a port**. New adapter = interface in `vendor/shared/adapters.ts` + `ContainerOverrides` entry + mock in `adapters/mocks.ts`.
- Building a service with its concrete stores → **wiring.ts** (`createXService(container)`).
- Needed by two modules → `modules/_shared/` (server-only) or `vendor/shared/` (also client/reviewer-core → run `/sync-shared`).
- Background job → handler registered in the service constructor via the `JobQueue` port; its first line parses the payload with Zod (R6).

## Workflow

**Writing or changing backend code**
1. Name the ring of every file you will touch. If a file already mixes rings, split it instead of adding to the mix.
2. Build inside-out: domain → ports → service → store/mapper → wiring → routes.
3. Take the shapes from [examples.md](examples.md) (canonical module + bad→good pairs from this repo).
4. `cd server && pnpm arch:check && pnpm typecheck`, plus unit tests for the service with fake ports.

**The hook blocked an edit.** A PostToolUse hook ran dependency-cruiser on that file and found a
*new* violation; the message names the rule ID. Fix the direction — move the code to its ring or put a
port in between. Do not add the edge to the baseline, do not route around the rule through a re-export,
do not loosen `.dependency-cruiser.cjs`. If the rule looks genuinely wrong for the case, stop and ask
the user.

**Touching a legacy file.** The baseline matches per import edge (from, to, rule), so a file already
in it can grow worse unnoticed — e.g. one more query in `pulls/routes.ts` passes the hook. Don't add
more of the same; move what you touch to its ring ([migration.md](migration.md) has the recipe).

**Reviewing a diff or PR.** Run `cd server && pnpm -s exec depcruise <changed paths> --config .dependency-cruiser.cjs --ignore-known --output-type err-long`,
then check the review-only rules (R4 return types, R5, R6, R11). Report each finding as
`R<n> · <severity> · file:line — problem — fix`. Severity: MUST → critical, SHOULD → warning,
pragmatism remarks → suggestion.

**Auditing a module** ("check layering of X"). Same command with `--no-ignore-known` on
`src/modules/<name>`; group by rule ID and propose steps in the order from [migration.md](migration.md).

## Enforcement (deterministic — the skill explains, these enforce)

- `server/.dependency-cruiser.cjs` — R1–R4, R7–R10 (+ `no-circular` as a warning). Rule comments say how to fix.
- `server/.dependency-cruiser-known-violations.json` — legacy baseline (35 edges on 2026-11-29). `pnpm arch:baseline` **only after fixing** violations; check with `git diff` that entries disappeared and none appeared.
- `.claude/hooks/onion-arch-check.sh` — PostToolUse on Edit/Write of `server/src/**/*.ts`; cruises that one file (~0.3 s), exit 2 on new violations.
- `pnpm arch:check` — whole tree (~0.5 s), new violations only.

## Neighbouring skills — use them, don't duplicate them

`fastify-best-practices` (mechanics inside routes.ts) · `drizzle-orm-patterns` (query/transaction API inside stores) ·
`zod` (edge schemas, R6) · `postgresql-table-design` and `/db-change` (schema, migrations) · `/sync-shared` (port or contract change in `vendor/shared`).

## Files in this skill

- [examples.md](examples.md) — read when writing a module/service/store or fixing a hook error: canonical module shape, transactions, tests, and bad→good pairs from this repo.
- [migration.md](migration.md) — read when touching a baseline file or planning a refactor: per-module state, order, step-by-step recipe.
- [references.md](references.md) — the sources behind each rule. For humans and deep dives; do not fetch them during normal work.

## Keep it learning

When a rule produced an awkward design or you hit a layering gotcha, record it with the
`engineering-insights` skill in `server/INSIGHTS.md` and cite the rule ID. Entries that repeat get
promoted into this file.
