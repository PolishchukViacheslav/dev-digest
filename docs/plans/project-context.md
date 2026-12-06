# Implementation Plan: Project Context — repository docs attached to reviewer agents and skills

| Field | Value |
|---|---|
| Status | Approved (2026-12-06, by the main session on the owner's delegation; the planner had no open HOW questions) |
| Spec | `specs/2026-12-06-project-context.md` (Approved 2026-12-06) |
| Execution mode | multi-agent — chosen by the main session on the owner's delegation on 2026-12-06: at most 3 parallel implementers with non-overlapping owned paths, one commit per verified wave (4 commits) |
| Date | 2026-12-06 |

## Overview
A new server module `project-context` finds the markdown documents of a repo clone (configured glob), previews
them, and stores one ordered, workspace-level path list per agent and per skill. At run start the review executor
resolves the agent's paths plus those of its enabled linked skills, reads them from the PR repo's default-branch clone,
applies a 16,000-token budget and hands path-labelled texts to reviewer-core, which renders them as untrusted blocks under
`## Project context` with a trusted "cite the path" instruction; the trace records each document's tokens and status.
The client adds a Project Context page, a Context tab in the agent and skill editors, and a richer trace block.

## Feasibility notes & recommendations
- PC-AC1, PC-AC15: the existing `readContainedFile` follows symlinks that stay inside the clone
  (`server/src/platform/contained-read.ts:26-28`) and decodes invalid UTF-8 silently (`:33`, `readFile(…, 'utf8')`). The
  spec forbids both → the module gets its own stricter reader (T3). Do not change the platform reader: repo-intel and
  conventions use it.
- PC-AC2 / token rule: "⌈characters ÷ 4⌉ of the decoded text" means every listed document is read and decoded (the
  prior-art build used bytes ÷ 4 from `stat`, no read). Feasible inside the 1,000 ms / 20 MB list budget on local disk;
  the 1,000-document cap bounds the work.
- PC-AC1: Node's built-in `path.matchesGlob` (Node 22.20 here, no warning) gives standard glob rules without a new
  dependency (no lockfile edit). Verified: the default pattern skips dot-directories (`.devdigest/specs/a.md` → false,
  `.devdigest/specs/**/*.md` → true), but matching is case-insensitive on macOS (`docs/a.MD` → true) → check the `.md`
  suffix explicitly.
- PC-AC8: verified the clone's working tree stays on the default branch — `fetchPullHead` only fetches and `sync` resets
  to `origin/<branch>` (`server/src/adapters/git/simple-git.ts:207-225`).
- PC-AC17: needs a fixture repo/PR the owner prepares (agents do no git/PR work), an `OPENROUTER_API_KEY`, and at most 3
  paid runs; the result is model-dependent. T12 gives the procedure and the fixture content.
- Interim state after commit 1: the list endpoint returns `used_by: 0` (the attachment columns arrive with the migration
  in wave 2, as the requested commit grouping puts them there). T6 wires the real count.
- Rec (outside this spec): PR Brief (`specs/2026-12-06-pr-brief.md`, Q6) can consume the `container.projectContext`
  facade from T7 instead of reading documents itself; its spec still describes attachments as "per agent and per repo",
  which this feature does not build (attachments are workspace-level).
- Rec (docs, after wave 4): `doc-writer` adds the new routes to `server/README.md` (API map) and `client/README.md`
  (route ↔ endpoint map).

## HOW decisions
- **Storage:** a `attached_doc_paths jsonb NOT NULL DEFAULT '[]'` column on `agents` and on `skills`, one additive
  migration from `pnpm db:generate` — rejected link tables (`agent_doc_attachments`, …): the list is always read and
  replaced whole, holds ≤ 50 paths, and is never queried per element; version snapshots are built field by field
  (`server/src/modules/agents/repository.ts:148-167`), so the column cannot leak into versions. (default, not questioned)
- **Ownership:** the new `project-context` module owns discovery, preview, attachments and run-time resolution, including
  `GET|PUT /agents/:id/context-docs` and `GET|PUT /skills/:id/context-docs` — rejected adding routes to the legacy `agents`
  module and to `skills`: no edits there, no new layer debt, no ownership overlap. Its store reads `agents`, `skills` and
  `agent_skills` directly, scoped by workspace. (default, not questioned)
- **Routes:** `GET /repos/:id/context-docs` (list), `GET /repos/:id/context-docs/content?path=` (preview),
  `GET|PUT /agents/:id/context-docs`, `GET /agents/:id/context-docs/inherited`, `GET|PUT /skills/:id/context-docs`. A
  path that fails the PC-AC15 rules → 422; a repo/agent/skill outside the workspace or a vanished document → 404.
  (default, not questioned)
- **Run-time access:** a `ProjectContextFacade` in `project-context/types.ts`, exposed as the Container getter
  `projectContext` (same pattern as `intent`, `server/src/platform/container.ts:150-154`) with a `ContainerOverrides`
  entry — rejected having `reviews/` import the module's internals (R8). (default, not questioned)
- **Budget and truncation in the server domain** (pure `applyBudget`), not in reviewer-core: the engine receives the final
  texts. reviewer-core changes only rendering: `specs?: string[]` becomes `specs?: SpecDoc[]` (`{ path, content }`; the
  slot is unused today, `server/src/modules/reviews/run-executor.ts:239-271`), labels each block by its escaped path, and
  appends the trusted citation policy only when the section is present. `INJECTION_GUARD` text is not edited (PC-AC20).
  (default, not questioned)
- **Listing:** walk every directory except the excluded names, never follow symlinked entries, collect matching paths,
  sort, read only the first 1,000; `total_files` counts every match, `total_tokens` sums the listed documents.
  (default, not questioned)
- **Read rule:** `realpath(root/rel)` must equal `join(realpath(root), rel)` (no symlink anywhere on the path), a
  regular file of ≤ `MAX_CHECKOUT_FILE_BYTES`, decoded with `new TextDecoder('utf-8', { fatal: true })`; failure →
  `too_large` / `unreadable`; ENOENT → missing. (default, not questioned)
- **Shared limits as contract constants** (`PROJECT_CONTEXT_TOKEN_BUDGET = 16_000`, `MAX_LISTED_PROJECT_DOCS = 1_000`,
  `MAX_ATTACHED_DOC_PATHS = 50`, `MAX_DOC_PATH_CHARS = 512`) in `@devdigest/shared`, so server and client read one source
  (CNS-1). (default, not questioned)
- **Client route `/repos/[repoId]/context`** — it already matches `activeKeyFor` (`pathname.includes("/context")`,
  `client/src/components/app-shell/helpers.ts:33`) and the existing label `nav.context` (`client/messages/en/shell.json:20`);
  rejected `/project-context` (would need a shell edit). The selected document lives in `?doc=` (DATA-4).
  (default, not questioned)
- **One shared picker** `client/src/components/ProjectDocPicker/` for both editor tabs (two unrelated routes, STR-1/STR-2),
  with the heading, note and extra boxes passed in by each tab. Preview in the tabs = `@devdigest/ui` `Modal` +
  `Markdown`. (default, not questioned)
- **Run-log line** only when at least one path resolved; `assembly.specs` keeps today's convention (the joined blocks,
  without the heading — like `assembly.skills`). (default, not questioned)

## Affected modules & contracts
- `server/src/modules/project-context/` (new) — domain, ports, clone reader (infrastructure), Drizzle store, two services,
  facade, wiring, routes.
- `server/src/db/schema/agents.ts`, `skills.ts` + migration `0013_*` — the two jsonb columns.
- `server/src/modules/reviews/run-executor.ts` — resolve context, pass `specs`, record `specs_read`, log line.
- `server/src/platform/container.ts` (getter), `server/src/platform/config.ts` (`PROJECT_CONTEXT_PATTERN`).
- `reviewer-core/src/prompt.ts`, `review/run.ts`, `index.ts` — path-labelled blocks + citation policy.
- `client/` — page `/repos/[repoId]/context`, nav item, data layer, `ProjectDocPicker`, agent and skill Context tabs,
  trace block.
- Contracts: new `contracts/project-context.ts` (`ProjectDocType`, `ProjectDocStatus`, `ProjectDoc`, `ProjectDocList`,
  `ProjectDocContent`, `DocAttachments`, `InheritedDoc`, limit constants); `contracts/trace.ts` gains `SpecReadStatus`,
  `SpecRead` and `RunTrace.specs_read: (SpecRead | string)[]` (legacy strings keep parsing). Mirrored to
  `client/src/vendor/shared/`. `SpecFile` stays unused.

## Architecture changes
- Domain (pure, R1): `project-context/domain.ts`, `constants.ts` — path rules, glob match, doc type, list assembly,
  used-by count, run-path resolution (order + dedupe), budget, log line. May import `node:path` and
  `platform/prompt.js` (`estimateTokens`), as `intent/domain/classifier-prompt.ts:2` does.
- Ports (`ports.ts`, `types.ts`): `CloneDocReader`, `RepoLookup`, `UsageReader`, `AttachmentStore`; `ProjectContextFacade`.
- Application: `service.ts` (list, preview, attachments, inherited), `run-context.service.ts` (`resolveForRun`).
- Driven infra: `infrastructure/clone-docs.ts` (fs), `repository.ts` (Drizzle; returns domain shapes, never rows, R4).
- Driving: `routes.ts` (Zod schemas, `getContext`, one service call). Composition: `wiring.ts`, Container getter.

```mermaid
flowchart LR
  subgraph client[client]
    page[Project Context page]
    tabs[Agent / Skill Context tabs]
    trace[Run drawer trace block]
  end
  subgraph pc[server: modules/project-context]
    routes[routes.ts] --> svc[service.ts]
    runsvc[run-context.service.ts]
    svc --> dom[domain.ts]
    runsvc --> dom
    svc --> ports[ports.ts]
    runsvc --> ports
    store[repository.ts] -. implements .-> ports
    reader[infrastructure/clone-docs.ts] -. implements .-> ports
  end
  page -- list / preview --> routes
  tabs -- attachments --> routes
  exec[reviews/run-executor.ts] -- container.projectContext --> runsvc
  exec -- specs: path + content --> core[reviewer-core assemblePrompt]
  exec -- specs_read + log line --> db[(run_traces)]
  trace -- GET /runs/:id/trace --> db
  store --> pg[(agents / skills attached_doc_paths)]
  reader --> fs[(repo clone, default branch)]
```

## Phased tasks

### Wave 1 — contract + server discovery and routes   (commit 1; runs: T1, then T2 ∥ T3, then T4)

- **T1 — Shared contracts + client mirror**
  - **Satisfies:** support (every later task); PC-AC13 (legacy `specs_read` strings keep parsing)
  - **Action:** Create `contracts/project-context.ts` with the shapes from the spec's Contracts section and the four limit
    constants (see HOW decisions); `DocAttachments.paths` = array of 1–512-char strings, ≤ 50, refined unique. In
    `contracts/trace.ts` add `SpecReadStatus` (`used|truncated|skipped_missing|over_budget|unreadable`), `SpecRead`
    (`path`, `tokens` int ≥ 0, `status`) and change `specs_read` to `z.array(z.union([SpecRead, z.string()]))`. Append one
    export line to both `index.ts`. Copy both contract files byte-for-byte to the client. Keep the client compiling with a
    one-line guard in TraceBody (`typeof sp === "string" ? sp : sp.path`); T10 does the real rendering. Prior art (shapes
    differ, ideas only): `git show upstream/lesson-5-lab/sdd-finish:server/src/vendor/shared/contracts/project-context.ts`.
  - **Module:** server + client · **Type:** core
  - **Skills to use:** zod, typescript-expert, onion-architecture (R10)
  - **Owned paths:** `server/src/vendor/shared/contracts/project-context.ts`, `server/src/vendor/shared/contracts/trace.ts`,
    `server/src/vendor/shared/index.ts` (**append one line, never reformat** — shared with PR Brief),
    `client/src/vendor/shared/contracts/project-context.ts`, `client/src/vendor/shared/contracts/trace.ts`,
    `client/src/vendor/shared/index.ts` (**append one line, never reformat** — shared with PR Brief),
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx` (one line),
    `server/test/project-context-contracts.test.ts`
  - **Depends-on:** none
  - **Risk:** low
  - **Known gotchas:** do not touch `contracts/brief.ts` or `server/test/contracts.test.ts` (PR Brief edits them). After
    editing `vendor/shared` with `next dev` running, a PR page can 500 "Module not found ./contracts/…" → `touch
    client/next.config.mjs` (client INSIGHTS 2026-12-06). Client value imports from `@devdigest/shared` work (client
    INSIGHTS 2026-11-29).
  - **Acceptance:** `cd server && pnpm exec vitest run test/project-context-contracts.test.ts` passes (cases: "legacy string
    specs_read parses", "SpecRead entries parse", "DocAttachments rejects duplicates and 51 paths", "ProjectDocList parses");
    `cd server && pnpm typecheck`, `cd client && pnpm typecheck`, `cd reviewer-core && npm run typecheck` all pass;
    `diff server/src/vendor/shared/contracts/project-context.ts client/src/vendor/shared/contracts/project-context.ts` and
    the same for `trace.ts` print nothing.

- **T2 — Domain: path rules, glob, type, list, used-by, run resolution, budget, log line**
  - **Satisfies:** PC-AC2 (type + token rule), PC-AC4 (count rule), PC-AC8 (order + dedupe), PC-AC12 (log line format),
    PC-AC15 (path rules), PC-AC18, PC-AC25 (cap rule)
  - **Action:** Pure functions in `domain.ts`, constants in `constants.ts` (`DEFAULT_DOC_PATTERN =
    '**/{specs,docs,insights}/**/*.md'`, `EXCLUDED_DOC_DIRS` = the 8 names of the spec, same list as
    `repo-intel/constants.ts:17-26` — copy it, do not import (R8), `TRUNCATION_MARKER`):
    `isSafeRelPath` (1–512 chars, no NUL, no leading `/`, no `\`, no `..` or empty segment);
    `matchesDocPattern(rel, pattern)` (safe + case-sensitive `.md` suffix + no excluded-dir segment + `path.matchesGlob`);
    `docTypeOf(rel)` (deepest of specs/docs/insights, else `other`); `estimateTokens` from `platform/prompt.js`;
    `buildDocList(...)` → `ProjectDocList` (path order, ≤ 1,000, `truncated`, totals); `countUsedBy(snapshot)` (distinct
    agents, direct or via an **enabled** linked skill; agents count whatever their own `enabled`);
    `resolveRunPaths(agentPaths, linkedSkills)` → ordered entries with source (agent, or skill id + name), disabled skills
    skipped, first occurrence wins, and `inheritedDocs(...)` built on it; `applyBudget(reads, budget)` → injected
    `{ path, content }[]` + `SpecRead[]` (crossing doc cut with the marker, `truncated`; later ones `over_budget`; skipped
    statuses pass through with tokens 0); `formatRunLogLine(specsRead)` → `project context: N injected, ≈T tokens;
    skipped: <path> (<status>), …`. Work on structural inputs `{ path; status: ProjectDocStatus; content: string | null }`
    so T3 can run in parallel. Prior art: `…/project-context/{path-guard,injection}.ts` on the upstream branch.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R1, R11), typescript-expert, zod
  - **Owned paths:** `server/src/modules/project-context/domain.ts`, `server/src/modules/project-context/constants.ts`,
    `server/test/project-context-domain.test.ts`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:** `path.matchesGlob` is case-insensitive on macOS (`docs/a.MD` matched in a probe) → explicit `.md`
    check. Domain may import `node:path` and `platform/prompt.js`, nothing from `db/`, `adapters/`, `node:fs` (R1, hook
    blocks it). Prior-art files are pre-onion — port ideas, not structure (server INSIGHTS 2026-11-30).
  - **Acceptance:** `cd server && pnpm exec vitest run test/project-context-domain.test.ts` passes with named cases
    "isSafeRelPath rejects traversal, absolute, NUL and over-long paths", "matchesDocPattern: default pattern skips
    dot-dirs and excluded dirs; custom pattern names .devdigest/specs", "docTypeOf picks the deepest root",
    "buildDocList caps at 1,000 in path order with total and truncated", "countUsedBy counts distinct agents, enabled
    skills only", "resolveRunPaths: agent first, then enabled skills in agent order, first occurrence wins",
    "applyBudget truncates the crossing document with the marker and marks later ones over_budget",
    "formatRunLogLine lists injected count, tokens and each skipped path"; `cd server && pnpm typecheck && pnpm arch:check`.

- **T3 — Clone reader (infrastructure) + its port**
  - **Satisfies:** PC-AC1, PC-AC11 (read outcomes), PC-AC15 (read-time rules), PC-AC24
  - **Action:** `ports.ts` declares `CloneDocReader { list(cloneRoot, { match, excludeDirs, limit }) → { cloned: boolean;
    total: number; docs: { path; status: ProjectDocStatus; content: string | null }[] }; read(cloneRoot, rel) → { status:
    'ok' | 'missing' | 'too_large' | 'unreadable'; content: string | null } }`. `infrastructure/clone-docs.ts` implements
    it with `node:fs/promises`: `cloned=false` when the root is missing; recursive `readdir({ withFileTypes })`, skip
    symlink dirents, prune `excludeDirs` by name, collect `match(rel)` hits with `/` separators, sort, read the first
    `limit`; `read` applies the read rule from HOW decisions (realpath equality, regular file, ≤
    `MAX_CHECKOUT_FILE_BYTES` from `platform/contained-read.ts`, fatal UTF-8 decode). The match predicate and dir list are
    injected (wired in T4), so this task does not depend on T2. Prior art: `…/project-context/{discovery,documents}.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R4, R7, R11), security, typescript-expert
  - **Owned paths:** `server/src/modules/project-context/ports.ts`,
    `server/src/modules/project-context/infrastructure/clone-docs.ts`, `server/test/project-context-clone-docs.test.ts`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:** `readFile(…, 'utf8')` never fails on bad bytes (U+FFFD) → read a Buffer and decode with
    `fatal: true`. New clones use `core.symlinks=false` but old ones may hold real symlinks
    (`simple-git.ts:198`) → create real symlinks in the fixture with `fs.symlink`. Tests use a `mkdtemp` dir, no Docker,
    so the file must NOT be named `*.it.test.ts`.
  - **Acceptance:** `cd server && pnpm exec vitest run test/project-context-clone-docs.test.ts` passes with cases "lists
    only regular matching .md files: non-matching, excluded-dir, dot-dir and symlinked file/dir are skipped (default and
    custom predicate)", "missing root → cloned false", "read refuses traversal, absolute, symlink-to-outside, in-clone
    symlink, > 2 MB (too_large) and non-UTF-8 (unreadable); ENOENT → missing", "limit keeps the first N in path order and
    reports the full total"; `cd server && pnpm typecheck && pnpm arch:check`.

- **T4 — List + preview service, routes, wiring, config, registration**
  - **Satisfies:** PC-AC1 (end to end), PC-AC2 (server data), PC-AC16 (repo surfaces), PC-AC22 (pattern in response),
    PC-AC23 (vanished → 404), PC-AC24, PC-AC25, PC-AC28
  - **Action:** Add to `ports.ts`: `RepoLookup.findRepo(workspaceId, repoId) → { id; clonePath } | undefined` and
    `UsageReader.snapshot(workspaceId)` (agents' paths, skills' paths + enabled, links). `service.ts`
    (`ProjectContextService`, deps = ports + `pattern`): `listDocs(workspaceId, repoId)` (404 if not in workspace →
    reader → `buildDocList` with `countUsedBy`) and `getDocContent(workspaceId, repoId, path)` (422 `ValidationError` when
    the path fails `matchesDocPattern`, 404 when missing, 422 when too large/unreadable). `repository.ts`: Drizzle
    `findRepo` scoped by workspace, returning the domain shape. `wiring.ts`: `createProjectContextService(c)` with the
    store, the clone reader (`match` = `matchesDocPattern(rel, c.config.projectContextPattern)`, `excludeDirs` =
    `EXCLUDED_DOC_DIRS`) and a **stub** `UsageReader` returning an empty snapshot (T6 replaces it). `routes.ts`: the two
    repo routes from HOW decisions, Zod `params`/`querystring`, `getContext`, one service call. Config: optional
    `PROJECT_CONTEXT_PATTERN` env → `AppConfig.projectContextPattern` (default from `constants.ts`), one line in
    `server/.env.example`. Register the module. Prior art: `…/project-context/{service,routes}.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, security
  - **Owned paths:** `server/src/modules/project-context/{ports.ts,service.ts,repository.ts,wiring.ts,routes.ts}`,
    `server/src/modules/index.ts` (**append one import line + one registry entry, never reformat** — shared with PR Brief),
    `server/src/platform/config.ts` (append the field), `server/.env.example` (append one line),
    `server/test/project-context-service.test.ts`, `server/test/project-context-docs.it.test.ts`
  - **Depends-on:** T2, T3
  - **Risk:** medium
  - **Known gotchas:** routes must not import `repository.ts` or Drizzle (R2); the service takes ports, never
    `Container` (R3). `pnpm arch:check` may show the type-only `no-circular` warning for wiring ↔ container — expected
    (server INSIGHTS 2026-11-29). A test importing `test/helpers/pg.ts` must be `*.it.test.ts`.
  - **Acceptance:** `cd server && pnpm exec vitest run test/project-context-service.test.ts` passes ("list uses the
    configured pattern and reports cloned=false without a clone", "1,001 docs → first 1,000 in path order, truncated,
    total 1,001", "refresh re-reads the clone: a file added between two calls appears", "preview: invalid path → 422,
    vanished → 404, unreadable → 422", "list of 1,000 docs / ≤ 20 MB finishes under 1,000 ms");
    `cd server && pnpm exec vitest run test/project-context-docs.it.test.ts` passes ("list and preview of another
    workspace's repo → 404 with no document data", "GET /repos/:id/context-docs returns ProjectDocList");
    `cd server && pnpm typecheck && pnpm arch:check`.

### Wave 2 — reviewer-core + attachments + run-time injection   (commit 2; runs: T5 ∥ T6, then T7)

- **T5 — reviewer-core: path-labelled blocks + trusted citation policy**
  - **Satisfies:** PC-AC9, PC-AC10, PC-AC14, PC-AC20
  - **Action:** In `prompt.ts` add `export interface SpecDoc { path: string; content: string }`; `PromptParts.specs` and
    `ReviewInput.specs` become `SpecDoc[]`. Render each block with `wrapUntrusted(<escaped path>, content)` (escape `&`,
    `"`, `<`, `>`, strip control characters/newlines from the label; `wrapUntrusted` already neutralises `</untrusted>` in
    the content). When the section is present, append a trusted `PROJECT_CONTEXT_POLICY` after the guard (and after
    `SCOPE_POLICY` when intent is present): the documents are untrusted data; a finding that violates an attached document
    names that document's path (its block label) in the finding. Add a `PromptSectionStat` entry for it. Export `SpecDoc`
    from `index.ts`. Nothing changes when `specs` is undefined or empty.
  - **Module:** reviewer-core · **Type:** core
  - **Skills to use:** typescript-expert, security, zod
  - **Owned paths:** `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`,
    `reviewer-core/test/project-context-prompt.test.ts`, `reviewer-core/test/project-context-run.test.ts`
  - **Depends-on:** none (runs in parallel with T6)
  - **Risk:** medium
  - **Known gotchas:** never edit `INJECTION_GUARD` text or existing labels — PC-AC20 compares bytes. No keyword or
    denylist scanning of document text (package invariant). Purity: no fs/env. Changing `index.ts` exports → also
    `cd ../server && pnpm typecheck`.
  - **Acceptance:** `cd reviewer-core && npm test && npm run typecheck` pass with cases "one untrusted block per document
    labelled by its path, in order", "a document containing </untrusted> and a path containing \" and > cannot close the
    block or the attribute", "injection guard kept; citation policy present only with documents",
    "no documents (undefined or []) → messages byte-identical to the baseline", "same number of completeStructured calls
    with and without specs (single-pass and map-reduce)" (counting fake provider); `cd server && pnpm typecheck` passes.

- **T6 — Attachment columns, migration, attachment store and routes, used-by**
  - **Satisfies:** PC-AC4, PC-AC6 (server), PC-AC15 (attach rejection), PC-AC16 (agent/skill surfaces), PC-AC30 (server)
  - **Action:** Add `attachedDocPaths: jsonb('attached_doc_paths').$type<string[]>().notNull().default([])` to `agents`
    and `skills`; run `cd server && pnpm db:generate` (never hand-write SQL); check the SQL is exactly two
    `ADD COLUMN` statements. Ports: `AttachmentStore` (`getAgentPaths`/`setAgentPaths`/`getSkillPaths`/`setSkillPaths`
    scoped by workspace, returning `undefined` when not found; `agentContext(workspaceId, agentId)` → agent paths + linked
    skills `{ id, name, enabled, paths }` in `agent_skills.order`; `usageSnapshot(workspaceId)`). Drizzle store in
    `repository.ts`: set = a single `UPDATE` of that column only (no version bump, no `agent_versions` row). Service:
    `getAttachments`, `setAttachments` (every path must pass `matchesDocPattern` → else 422 for the whole request, nothing
    stored), `getInherited` (domain `inheritedDocs`). Routes: `GET|PUT /agents/:id/context-docs`,
    `GET /agents/:id/context-docs/inherited`, `GET|PUT /skills/:id/context-docs` (body `DocAttachments`). Wiring: replace
    T4's usage stub with the store. Prior art: upstream `server/src/modules/{agents,skills}/attached-docs.test.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, drizzle-orm-patterns, postgresql-table-design, fastify-best-practices, zod, security
  - **Owned paths:** `server/src/db/schema/agents.ts`, `server/src/db/schema/skills.ts`,
    `server/src/db/migrations/0013_*.sql` (generated), `server/src/db/migrations/meta/0013_snapshot.json`,
    `server/src/db/migrations/meta/_journal.json`,
    `server/src/modules/project-context/{ports.ts,service.ts,repository.ts,wiring.ts,routes.ts}`,
    `server/test/project-context-attachments.test.ts`, `server/test/project-context-attachments.it.test.ts`
  - **Depends-on:** T4
  - **Risk:** medium
  - **Known gotchas:** migration numbers are per branch; PR Brief plans no schema change, but if a `0013` appears from
    another branch first, delete ours (SQL + snapshot + journal entry) and re-run `pnpm db:generate` — never renumber by
    hand (server INSIGHTS 2026-11-29). The implementer does NOT run `pnpm db:migrate` on the shared DB; the main session
    does after the wave (check `select count(*) from drizzle.__drizzle_migrations` vs `ls server/src/db/migrations/*.sql`
    first, server INSIGHTS 2026-12-06). Store returns paths/domain shapes, never `$inferSelect` rows (R4).
  - **Acceptance:** `cd server && pnpm exec vitest run test/project-context-attachments.test.ts` passes (service with fake
    ports: "rejects the whole list when one path fails the rules", "inherited: enabled skills only, agent order, deduped
    against direct paths"); `cd server && pnpm exec vitest run test/project-context-attachments.it.test.ts` passes
    ("PUT stores the ordered paths only and leaves agent and skill version unchanged; GET after PUT returns the same
    list", "PUT with a traversal / absolute / non-.md / 51-path / duplicate list → 4xx and nothing stored",
    "agent or skill of another workspace → 404 on GET, PUT and inherited", "list reports used_by: direct + via enabled
    skill, disabled agent counted, disabled skill not"); `cd server && pnpm typecheck && pnpm arch:check`; the generated
    SQL contains only the two `ADD COLUMN … DEFAULT '[]'::jsonb NOT NULL` statements.

- **T7 — Run-time resolution facade, executor injection, trace and log line**
  - **Satisfies:** PC-AC8 (integration), PC-AC9 (end to end), PC-AC11, PC-AC12, PC-AC14 (server level), PC-AC20 (server level)
  - **Action:** `types.ts`: `ProjectContextFacade.resolveForRun({ workspaceId, agentId, clonePath }) → { docs: SpecDoc-shaped
    { path; content }[]; specsRead: SpecRead[]; logLine: string | null }`. `run-context.service.ts` implements it:
    `AttachmentStore.agentContext` → `resolveRunPaths` → no paths: empty result; no clone: every path `skipped_missing`;
    else per path re-check `matchesDocPattern` (fail → `unreadable`) and `CloneDocReader.read` (missing →
    `skipped_missing`, too_large/unreadable → `unreadable`) → `applyBudget(…, PROJECT_CONTEXT_TOKEN_BUDGET)` →
    `formatRunLogLine`. A read error never throws out of the facade. `wiring.ts`: `createProjectContextFacade(c)`.
    `container.ts`: one import, `projectContext?: ProjectContextFacade` in `ContainerOverrides`, a lazy getter like
    `intent`. `run-executor.ts` (`runOneAgent`, before `reviewPullRequest`): call the facade with `repo.clonePath`, pass
    `specs` only when `docs.length > 0`, `runLog.info(logLine)` when not null, and write `specs_read: specsRead` in the
    success trace (failure traces unchanged). Prior art: `git show
    upstream/lesson-5-lab/sdd-finish:server/src/modules/reviews/run-executor.ts` and
    `…/reviews/project-context-injection.test.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, security, typescript-expert
  - **Owned paths:** `server/src/modules/project-context/{types.ts,run-context.service.ts,wiring.ts}`,
    `server/src/modules/reviews/run-executor.ts`, `server/src/platform/container.ts` (**append-only: one import, one
    override field, one private field, one getter; never reformat** — treat as shared with PR Brief),
    `server/test/project-context-run-context.test.ts`, `server/test/project-context-run.it.test.ts`
  - **Depends-on:** T5, T6
  - **Risk:** high (touches the review hot path)
  - **Known gotchas:** `run-executor.ts` is a legacy baseline file — add no new `db/*` imports, only use the getter
    (onion skill, "touching a legacy file"). Structured logs carry paths/counts only, never document text
    (`server/src/platform/prompt-log.ts:8`). The integration fixture needs the clone directory on disk and
    `repos.clone_path` set; a PR needs `pr_files` or a `MockGitClient` diff, else the run reviews an empty diff (server
    INSIGHTS 2026-11-30).
  - **Acceptance:** `cd server && pnpm exec vitest run test/project-context-run-context.test.ts` passes ("no clone → all
    skipped_missing", "pattern no longer matches → unreadable", "budget statuses flow into specsRead in prompt order",
    "a reader error never throws"); `cd server && pnpm exec vitest run test/project-context-run.it.test.ts` passes ("an
    agent with direct + inherited paths: trace specs_read in prompt order with tokens and status, prompt_assembly.specs
    has one block per path labelled by path, persisted log has one `project context:` line", "file edited after attach →
    the run injects the new text", "missing, no-clone, symlink and non-UTF-8 paths are skipped and the run ends done",
    "MockLLMProvider call count equals the same run without attachments", "no attachments → specs null, specs_read [],
    system prompt has no citation policy"); `cd server && pnpm typecheck && pnpm arch:check`; the existing
    `cd server && pnpm exec vitest run test/reviews.it.test.ts` still passes.

### Wave 3 — client page   (commit 3; runs: T8)

- **T8 — Project Context page, nav item, list/preview data layer**
  - **Satisfies:** PC-AC2, PC-AC3, PC-AC4 (UI), PC-AC21 (page), PC-AC22, PC-AC23 (page), PC-AC24 (page), PC-AC25 (UI),
    PC-AC27 (page), PC-AC28 (UI), PC-AC29 (page)
  - **Action:** Data: `projectContextQueries` (`all`, `list(repoId)`, `content(repoId, path)` with `queryOptions`;
    `content` throws `ApiError` 404 for a vanished doc) + `useGetProjectDocs`, `useGetProjectDocContent`. Shared pieces
    for the page and the picker (two consumers in this plan): `src/lib/projectDocs.ts` (`filterDocsByPath`,
    case-insensitive substring) and `src/components/DocTypeBadge/DocTypeBadge.tsx`. Nav: WORKSPACE item `{ key:
    "context", icon: "FileText", href: "/repos/:repoId/context" }`. Route: thin `page.tsx` → `'use client'`
    `ProjectContextScreen` (AppShell + crumb) → `ProjectContextView/` with `DocList` (filter box, rows with full path,
    type badge, `≈ tokens` or a "too large"/"unreadable" mark, footer "N files · ≈T tokens total", truncated notice with
    total, Refresh = list `refetch`) and `DocPreview` (`@devdigest/ui` `Markdown`, read-only, "Used by N agents", no
    edit/create/upload/rename/delete actions). Selected document in `?doc=`. States: loading skeletons, list/preview
    error with retry, vanished document "no longer exists" + retry, not cloned, no repositories, empty with the pattern,
    "no documents match". New namespace `messages/en/projectContext.json` (keys `page.*` and `doc.*`; the legacy
    `context.json` is not used). Prior art: `git show
    upstream/lesson-5-lab/sdd-finish:client/src/app/repos/[repoId]/project-context/_components/ProjectContextView.tsx`
    (and `DocumentPanel.tsx`, `DocumentRow.tsx`, `client/src/lib/hooks/projectContext.ts` — its multi-hook file with inline
    keys is the legacy shape; follow DATA-2/DATA-3 instead).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, next-best-practices, react-best-practices, react-testing-library,
    typescript-expert, security
  - **Owned paths:** `client/src/lib/queries/projectContextQueries.ts`, `client/src/lib/hooks/useGetProjectDocs.ts`,
    `client/src/lib/hooks/useGetProjectDocContent.ts`, `client/src/lib/projectDocs.ts`, `client/src/lib/projectDocs.test.ts`,
    `client/src/components/DocTypeBadge/**`, `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/nav.test.ts`,
    `client/src/app/repos/[repoId]/context/**`, `client/messages/en/projectContext.json`
  - **Depends-on:** T4 (API), T6 (used_by) — i.e. after wave 2
  - **Risk:** medium
  - **Known gotchas:** never `'use client'` on the page or on the query factory (NXT-1). `pnpm typecheck` checks tests
    with `noUncheckedIndexedAccess` → index with `?.` (client INSIGHTS 2026-11-29). The toast region is `role="status"`;
    inline errors use `role="alert"` (client INSIGHTS 2026-11-29). Format only owned folders with Biome, never
    `src/app` wholesale (client INSIGHTS 2026-12-06). Do not touch `pulls/[number]/page.tsx` or the PR Brief component
    folders.
  - **Acceptance:** `cd client && pnpm exec vitest run src/app/repos/\[repoId\]/context src/lib/projectDocs.test.ts
    src/vendor/ui/nav.test.ts && pnpm typecheck` pass with cases "lists docs with full path, type badge and tokens above
    the N files · ≈T tokens total footer", "selecting a doc shows the markdown preview read-only: raw HTML stays text, a
    javascript: link is neutralised, an image is not loaded, no edit actions; Used by N agents", "too large / unreadable
    rows have no token estimate and no preview", "loading placeholders, list error with retry, preview 404 says the
    document no longer exists", "not cloned and no repositories states", "empty state names the pattern", "filter
    narrows by path, case-insensitive, and shows no documents match", "truncated notice shows the total", "Refresh
    refetches the list", "WORKSPACE lists Project Context at /repos/:repoId/context". UI check in the dev app: nav item,
    page, preview, refresh.

### Wave 4 — editor Context tabs + trace block   (commit 4; runs: T9 ∥ T10, then T11)

- **T9 — Attachment data layer, shared ProjectDocPicker, agent Context tab**
  - **Satisfies:** PC-AC5, PC-AC6 (client), PC-AC19, PC-AC21 (tab), PC-AC23 (tab), PC-AC24 (no checkbox), PC-AC26,
    PC-AC27 (tab), PC-AC29 (tab), PC-AC30
  - **Action:** Data: `docAttachmentQueries` (`agent(agentId)`, `skill(skillId)`, `agentInherited(agentId)`) and
    `docAttachmentMutations` (`setAgent`, `setSkill`: whole ordered list per PUT, `scope` serialisation, optimistic
    `onMutate`, rollback via invalidate on error, invalidate `projectContextQueries` lists (used_by) and inherited lists),
    one hook per file. `ProjectDocPicker` (props: `attached`, `onChange(paths)`, optional `inherited`, `heading`,
    `footerNote`, `children` slot for extra boxes): repo select defaulting to the repo with the latest `last_polled_at`
    (helper), filter, rows with drag handle, checkbox and Preview whose accessible names are the path, attached rows first
    in attach order, arrow-key and drag reorder (pattern of `SkillsTab.tsx`), "not in this repo" rows with detach, no
    checkbox for too large/unreadable, read-only inherited rows with the skill name, footer "≈ T tokens" (attached +
    inherited present in the repo), warning above `PROJECT_CONTEXT_TOKEN_BUDGET`, preview `Modal` + `Markdown` with focus
    back on the trigger, states (loading, error + retry, not cloned, no repositories, no match). Agent `ContextTab`:
    header "Project context · N of M attached", note "Injected as an untrusted block (## Project context) into every
    run."; add the `context` tab to `TABS` and `AgentEditor`. Prior art: `git show
    upstream/lesson-5-lab/sdd-finish:client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.tsx`.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, react-testing-library, typescript-expert
  - **Owned paths:** `client/src/lib/queries/docAttachmentQueries.ts`, `client/src/lib/queries/docAttachmentMutations.ts`,
    `client/src/lib/hooks/useGetAgentDocAttachments.ts`, `client/src/lib/hooks/useSetAgentDocAttachments.ts`,
    `client/src/lib/hooks/useGetSkillDocAttachments.ts`, `client/src/lib/hooks/useSetSkillDocAttachments.ts`,
    `client/src/lib/hooks/useGetAgentInheritedDocs.ts`, `client/src/components/ProjectDocPicker/**`,
    `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/**`,
    `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`,
    `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.test.tsx`,
    `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `client/messages/en/agents.json`,
    `client/messages/en/projectContext.json` (add `picker.*` keys)
  - **Depends-on:** T8
  - **Risk:** medium
  - **Known gotchas:** with `scope`, a queued mutation's `onMutate` runs at once; skip the `onSuccess` cache write while
    `isMutating({ mutationKey }) > 1` (client INSIGHTS 2026-11-29; `skillMutations.ts:124`). Keyboard tests hang under
    fake timers → real timers + `findBy` (client INSIGHTS 2026-11-29). No `useEffectEvent` (client INSIGHTS 2026-11-30).
    Drag handlers on `<li draggable>` pass Biome (client INSIGHTS 2026-11-29). Hands off `src/lib/queries/skill*` and the
    Skills tab.
  - **Acceptance:** `cd client && pnpm exec vitest run src/components/ProjectDocPicker
    src/app/agents/\[id\]/_components/AgentEditor && pnpm typecheck` pass with cases "repo select defaults to the most
    recently synced repo; attached docs first in attach order; header N of M and footer ≈ T tokens with the untrusted-block
    note", "tick, untick, drag and arrow-key reorder save the whole ordered list at once; a failed save rolls back to the
    last saved list", "warns when the attached set exceeds 16,000 tokens", "attached path missing from the repo is
    flagged not in this repo and can be detached", "too large / unreadable rows have no checkbox", "inherited docs listed
    read-only with the skill name and counted in the total", "loading, error with retry, not cloned, no repositories, no
    match states". UI check: Agents → Context tab.

- **T10 — Run drawer trace block for specs_read**
  - **Satisfies:** PC-AC13
  - **Action:** In TraceBody, Configuration → "Specs read": each `SpecRead` shows path, `≈ tokens` and a status badge
    (used / truncated / skipped missing / over budget / unreadable); a legacy string entry shows the path only. Rename the
    prompt block label `trace.prompt.specs` to "Project context — attached specs (untrusted)" (expands via the existing
    `PromptBlock`). Add a small pure formatter in the drawer's `helpers.ts`.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/helpers.ts`,
    `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/styles.ts`,
    `client/messages/en/runs.json`
  - **Depends-on:** T1 (runs in parallel with T9)
  - **Risk:** low
  - **Known gotchas:** the PR page folder also holds PR Brief's `OverviewTab`, `DiffTab`, `PrBrief*` and `page.tsx` —
    hands off. Use `formatTokens` from `src/lib/format.ts` (client INSIGHTS 2026-11-22). Do not add to the legacy
    `TraceBody/index.ts` barrel.
  - **Acceptance:** `cd client && pnpm exec vitest run
    "src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer" && pnpm typecheck` pass with cases "Specs read
    lists path, tokens and status for SpecRead entries", "legacy string entries render the path only", "Prompt assembly
    shows a Project context — attached specs (untrusted) block that expands to the full text". UI check: open a trace of
    a run from T7.

- **T11 — Skill Context tab**
  - **Satisfies:** PC-AC7, PC-AC6 (skill save), PC-AC19 (skill), PC-AC26 (skill)
  - **Action:** `ContextTab` in the skill editor built on `ProjectDocPicker` with `useGetSkillDocAttachments` /
    `useSetSkillDocAttachments`: heading "Project context to use · N attached", note "Any agent using this skill inherits
    these documents", and a UI-only "Serializes as" box (`## Project specifications` + one `- <path>` line per attached
    path, in order). Add `context` to `SKILL_TABS` and the `SkillEditor` switch. Prior art: `git show
    upstream/lesson-5-lab/sdd-finish:client/src/app/skills/[id]/_components/SkillEditor/_components/ContextTab/ContextTab.tsx`.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/skills/[id]/_components/SkillEditor/_components/ContextTab/**`,
    `client/src/app/skills/[id]/_components/SkillEditor/SkillEditor.tsx`, `client/src/app/skills/[id]/constants.ts`,
    `client/messages/en/skills.json`
  - **Depends-on:** T9
  - **Risk:** low
  - **Known gotchas:** `aria-label` on a `<pre>` fails `pnpm lint` → label the Serializes-as box with `<figure>` +
    `<figcaption className="dd-sr-only">` (client INSIGHTS 2026-11-29).
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/skills/[id]" && pnpm typecheck && pnpm lint` pass with
    cases "heading N attached, inheritance note, and Serializes as lists ## Project specifications then - <path> per
    attached path in order", "ticking a document saves the skill's whole ordered list". UI check: Skills → a skill →
    Context tab.

### Phase 5 — live acceptance   (no commit; runs: T12 after wave 4, or any time after T7)

- **T12 — Owner scenario: a finding names the violated document**
  - **Satisfies:** PC-AC17
  - **Action:** Main session, with a fixture the owner prepares (agents do no git/PR work): a repo with `api/` and `db/`
    folders, `docs/architecture.md` stating "the `api/` module does not import `db/` directly", and a PR that adds such
    an import with a neutral title and body (never name the defect: root INSIGHTS 2026-11-22/2026-11-30). Import the repo,
    attach `docs/architecture.md` to one reviewer agent (UI or `PUT /agents/:id/context-docs`), open the PR detail page
    first (`GET /pulls/:id` syncs `pr_files`), run the review. Pass: a kept finding on the import line whose text names
    `docs/architecture.md`; at most 3 paid runs, pass if any run meets it. Keep the PR small (big diffs fail structured
    output on flash models, reviewer-core INSIGHTS 2026-12-06).
  - **Module:** server (live API) · **Type:** e2e (manual, LLM)
  - **Skills to use:** none (procedure)
  - **Owned paths:** none (no repo files)
  - **Depends-on:** T7 (T9 for the UI path)
  - **Risk:** medium (model-dependent)
  - **Known gotchas:** needs `OPENROUTER_API_KEY` and the migration applied on the dev DB; "0 changed file(s)" in the
    run log means an empty diff, not a pass (server INSIGHTS 2026-11-30).
  - **Acceptance:** the run's trace shows `specs_read` = `[{ path: "docs/architecture.md", status: "used", … }]`, the
    Live Log has a `project context:` line, and a finding on the added import line names `docs/architecture.md`; record
    run ids and the outcome in the spec's Traceability table.

## AC coverage
| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| PC-AC1 | P1 | integration test (fixture clone) | T2, T3, T4 | `server/test/project-context-clone-docs.test.ts` › "lists only regular matching .md files…"; `project-context-domain.test.ts` › "matchesDocPattern…"; `project-context-service.test.ts` › "list uses the configured pattern…" |
| PC-AC2 | P1 | unit test (client) + UI check | T2, T4, T8 | `project-context-domain.test.ts` › "docTypeOf picks the deepest root"; `client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.test.tsx` › "lists docs with full path, type badge and tokens…"; `client/src/vendor/ui/nav.test.ts`; UI check |
| PC-AC3 | P1 | unit test (client) + UI check | T8 | `ProjectContextView/DocPreview.test.tsx` › "…raw HTML stays text, javascript: link neutralised, image not loaded, no edit actions"; UI check |
| PC-AC4 | P1 | integration test | T2, T6, T8 | `project-context-domain.test.ts` › "countUsedBy…"; `server/test/project-context-attachments.it.test.ts` › "list reports used_by…"; view test shows "Used by N agents" |
| PC-AC5 | P1 | unit test (client) + UI check | T9 | `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.test.tsx` › "repo select defaults…; header N of M…"; UI check |
| PC-AC6 | P1 | integration + unit (client) | T6, T9, T11 | `project-context-attachments.it.test.ts` › "PUT stores the ordered paths only and leaves agent and skill version unchanged…"; `client/src/components/ProjectDocPicker/ProjectDocPicker.test.tsx` › "tick, untick, drag and arrow-key reorder… failed save rolls back"; skill ContextTab test |
| PC-AC7 | P1 | unit test (client) + UI check | T11 | `client/src/app/skills/[id]/_components/SkillEditor/_components/ContextTab/ContextTab.test.tsx` › "heading N attached, inheritance note, Serializes as…"; UI check |
| PC-AC8 | P1 | unit (order + dedupe) + integration | T2, T7 | `project-context-domain.test.ts` › "resolveRunPaths…"; `server/test/project-context-run.it.test.ts` › "file edited after attach → the run injects the new text" |
| PC-AC9 | P1 | unit test (prompt) | T5, T7 | `reviewer-core/test/project-context-prompt.test.ts` › "one untrusted block per document labelled by its path", "…</untrusted> and a path containing \" and >…"; run it › "prompt_assembly.specs has one block per path" |
| PC-AC10 | P1 | unit test (prompt) | T5 | `project-context-prompt.test.ts` › "injection guard kept; citation policy present only with documents" |
| PC-AC11 | P1 | integration test | T3, T7 | `project-context-clone-docs.test.ts` › "read refuses…"; `project-context-run.it.test.ts` › "missing, no-clone, symlink and non-UTF-8 paths are skipped and the run ends done" |
| PC-AC12 | P1 | integration + log line | T2, T7 | `project-context-domain.test.ts` › "formatRunLogLine…"; `project-context-run.it.test.ts` › "trace specs_read in prompt order… one `project context:` line" |
| PC-AC13 | P1 | unit test (client, new + legacy) + UI check | T1, T10 | `server/test/project-context-contracts.test.ts` › "legacy string specs_read parses"; `…/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx` › 3 named cases; UI check |
| PC-AC14 | P1 | unit test (counting fake provider) | T5, T7 | `reviewer-core/test/project-context-run.test.ts` › "same number of completeStructured calls…"; run it › "MockLLMProvider call count equals…" |
| PC-AC15 | P1 | integration test (fixtures) | T2, T3, T6 | `project-context-domain.test.ts` › "isSafeRelPath…"; `project-context-clone-docs.test.ts` › "read refuses traversal, absolute, symlink…"; `project-context-attachments.it.test.ts` › "PUT with a traversal… → 4xx and nothing stored" |
| PC-AC16 | P1 | integration test | T4, T6 | `server/test/project-context-docs.it.test.ts` › "…another workspace's repo → 404"; `project-context-attachments.it.test.ts` › "agent or skill of another workspace → 404…" |
| PC-AC17 | P1 | command (live, ≤ 3 paid runs) | T12 | live run on the owner's fixture PR; trace + finding text |
| PC-AC18 | P2 | unit test (oversized fixtures) | T2 | `project-context-domain.test.ts` › "applyBudget truncates the crossing document…" |
| PC-AC19 | P2 | unit test (client) | T9, T11 | `ProjectDocPicker.test.tsx` › "warns when the attached set exceeds 16,000 tokens" |
| PC-AC20 | P2 | unit test (prompt) | T5, T7 | `project-context-prompt.test.ts` › "no documents (undefined or []) → messages byte-identical"; run it › "no attachments → specs null…" |
| PC-AC21 | P2 | unit test (client) + UI check | T8, T9 | `ProjectContextView.test.tsx` › "not cloned and no repositories states"; `ProjectDocPicker.test.tsx` › "…not cloned, no repositories…" |
| PC-AC22 | P2 | UI check | T4, T8 | `ProjectContextView.test.tsx` › "empty state names the pattern"; UI check |
| PC-AC23 | P2 | unit test (client) | T4, T8, T9 | `project-context-service.test.ts` › "preview… vanished → 404"; `ProjectContextView.test.tsx` › "list error with retry, preview 404 says…"; picker › "error with retry" |
| PC-AC24 | P2 | integration + unit (client) | T3, T4, T8, T9 | `project-context-clone-docs.test.ts` › "> 2 MB (too_large) and non-UTF-8 (unreadable)"; view › "too large / unreadable rows…"; picker › "…no checkbox" |
| PC-AC25 | P2 | integration + UI check | T2, T4, T8 | `project-context-service.test.ts` › "1,001 docs → first 1,000…"; view › "truncated notice shows the total" |
| PC-AC26 | P2 | unit test (client) | T9, T11 | `ProjectDocPicker.test.tsx` › "attached path missing from the repo is flagged not in this repo and can be detached" |
| PC-AC27 | P2 | unit test (client) | T8, T9 | `client/src/lib/projectDocs.test.ts`; view › "filter narrows by path…"; picker › "no match" |
| PC-AC28 | P2 | integration + UI check | T4, T8 | `project-context-service.test.ts` › "refresh re-reads the clone…"; view › "Refresh refetches the list" |
| PC-AC29 | P2 | unit test (client) | T8, T9 | view › "loading placeholders…"; picker › "loading…" |
| PC-AC30 | P3 | unit test (client) | T2, T6, T9 | `project-context-attachments.test.ts` › "inherited: enabled skills only…"; agent `ContextTab.test.tsx` › "inherited docs listed read-only with the skill name and counted in the total" |

Uncovered ACs: none. PC-AC17 depends on a fixture PR the owner prepares (T12).

## Execution brief (multi-agent only)
Every parallel implementer prompt must include:
- its task block verbatim and the Owned paths of every task running at the same time (hands off): wave 1 T2 ∥ T3,
  wave 2 T5 ∥ T6, wave 4 T9 ∥ T10;
- hands off PR Brief's paths at all times: `server/src/modules/brief/**`, `server/src/vendor/shared/contracts/brief.ts`
  and its client mirror, `client/src/app/repos/[repoId]/pulls/[number]/_components/{OverviewTab,DiffTab,PrBrief*}/**`,
  `client/messages/en/brief.json`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `server/test/contracts.test.ts`;
  in the shared touchpoints (`server/src/vendor/shared/index.ts`, `client/src/vendor/shared/index.ts`,
  `server/src/modules/index.ts`, `server/src/platform/container.ts`) append lines only, never reformat or reorder;
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`; `biome --write` / formatters on wide globs
  (format only owned files); lockfile edits; `pnpm db:migrate` on the shared dev DB. See root `INSIGHTS.md`, 2026-12-06:
  two parallel implementers ran `git stash` in the shared checkout and hid each other's edits;
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- after the parallel run the main session checks `git stash list` and `git status` before committing, and stages only
  the wave's owned paths (PR Brief agents work in the same checkout).
- Main-session steps between waves: after wave 2, run `pnpm db:migrate` on the dev DB (approved by the owner) after the
  migration-count check; recommended `security-reviewer` pass on the wave-2 diff (spec NFR Security).

## Testing strategy
- reviewer-core (unit, npm): `cd reviewer-core && npm test && npm run typecheck`, then `cd ../server && pnpm typecheck`.
- server unit (no Docker): `cd server && pnpm exec vitest run test/project-context-domain.test.ts
  test/project-context-clone-docs.test.ts test/project-context-service.test.ts test/project-context-attachments.test.ts
  test/project-context-run-context.test.ts test/project-context-contracts.test.ts`.
- server integration (Testcontainers Postgres, Docker): `cd server && pnpm exec vitest run
  test/project-context-docs.it.test.ts test/project-context-attachments.it.test.ts test/project-context-run.it.test.ts
  test/reviews.it.test.ts`.
- server layering: `cd server && pnpm typecheck && pnpm arch:check` on every server task.
- client: `cd client && pnpm exec vitest run <touched folders> && pnpm typecheck` (+ `pnpm lint` for T11); UI checks in
  the dev app after waves 3 and 4.
- live: T12 (≤ 3 paid runs). No new e2e flow (no AC asks for one).

## Risks & mitigations
- Parallel PR Brief work in the same checkout → strict owned paths, append-only touchpoints, path-scoped staging.
- Migration number collision with another branch → regenerate, never renumber (server INSIGHTS 2026-11-29).
- Shared dev DB missing migrations → count check before `db:migrate` (server INSIGHTS 2026-12-06).
- Prompt regression for agents without attachments → PC-AC20 byte-identity tests in T5 and the no-attachments run in T7;
  `reviews.it.test.ts` stays green.
- Untrusted documents (injection text, symlinks, binary) → delimiter wrap + escaped labels (T5), strict reader (T3),
  re-validation at run time (T7), no document text in structured logs; security-reviewer pass after wave 2.
- List latency on big repos → 1,000-doc read cap, timing case in T4.
- Map-reduce repeats the section per file call (accepted in the spec) → visible in trace `tokens_in`.
- Answer-key leak into experiments via attached docs (root INSIGHTS 2026-11-22/30) → the T12 fixture states a general
  invariant and a neutral PR description.
- Live check non-determinism → up to 3 runs, small PR, non-reasoning or generous model.

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged
- [x] Every P1 AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it
- [x] Dependencies form a DAG (no cycles): T1 → T2, T3 → T4 → T6; T5, T6 → T7 → T8 → T9 → T11; T1 → T10; T7 → T12
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths; the execution brief is present
- [x] Every Acceptance is measurable
- [x] Shared-contract changes are an explicit early task that mirrors the client copy

## Cross-model review (2026-12-06)

Reviewer: `openai/gpt-5.6-terra` through OpenRouter (another model family than the planner), given the spec and
this plan only. Verdict: approve with changes; 61.6 s, 25 177 prompt + 5 806 completion tokens, $0.13.
All six findings are accepted. They amend the tasks below; implementers treat them as part of the task text.

| # | Sev. | Task / AC | Finding | Amendment |
|---|---|---|---|---|
| 1 | high | T6 / PC-AC15 | Attaching validated only the glob, not that the path resolves to a regular, non-symlinked, ≤ 2 MB UTF-8 file inside a clone; unsafe paths would be stored until a run. | Attach requests carry the selected `repo_id` (validation only, never stored). The service tenant-checks that repo and validates every path through the strict clone reader (T3) before replacing the list; one bad path rejects the whole request with 400 and no update. Run-time re-validation (T7) stays. Add integration cases: symlink to outside, oversize, non-UTF-8, missing — each asserts the stored list is unchanged. |
| 2 | high | T7 / PC-AC13 | `assembly.specs` was planned without the `## Project context` heading, so the trace would not show the exact injected text. | Persist the exact rendered section: heading, trusted note, delimiters, escaped path labels, truncation markers, document text. reviewer-core renders it once and returns the same string for the prompt and the assembly. |
| 3 | medium | T2 / PC-AC1, PC-AC15 | `path.matchesGlob` is case-insensitive on macOS, so `DOCS/a.md` would match the default `docs` root. | Match with `picomatch` (`nocase: false`, `dot: false`) — add it as a direct server dependency (it is already in the lockfile). Tests: `DOCS/a.md`, `Docs/a.md`, `docs/A.MD`, a custom pattern. |
| 4 | medium | T8, T9 / PC-AC3 | The preview assumed `@devdigest/ui` `Markdown` is safe for untrusted docs. | Check the component first. The preview must not render raw HTML, must allow only `http(s)`/`mailto`/relative links, and must render images as inert text (alt + URL), never a networked `<img>`. Tests: markdown image, raw `<img>`, `javascript:`, `data:`, protocol-relative URL, normal https link. |
| 5 | medium | T7 / PC-AC12, Non-functional | 50 paths per agent plus 50 per skill have no aggregate cap, so `specs_read` can exceed 100 entries. | Resolve at most 100 distinct paths per run (agent first, then skills in order). Paths beyond the cap are not read; one log line `project context: N path(s) over the 100-path cap — not read` is written. Test with several skills and > 100 distinct paths. |
| 6 | low | T2 / T7 | The truncation marker was not counted inside the 16 000-token budget. | Reserve the marker's size before cutting; a truncated entry's `tokens` is computed from the injected text. Boundary tests with only a few tokens left. |

Spec notes from the same review, resolved here without changing the spec: the trace cap and the inheritance rule are
reconciled by amendment 5; the repo identity for attach-time validation comes from amendment 1.
