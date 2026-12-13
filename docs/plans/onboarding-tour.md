# Implementation Plan: Onboarding Tour — per-repo five-part tour from repo facts plus one model call

| Field | Value |
|---|---|
| Status | Approved (2026-12-06, by the main session on the owner's delegation; the planner reported no open HOW questions) |
| Spec | `specs/2026-12-06-onboarding-tour.md` (Approved 2026-12-06) |
| Execution mode | multi-agent — chosen by the owner (relayed by the main session) on 2026-12-06: server and client strands are independent after the shared contract; at most 3 parallel implementers, the main session commits after each verified wave |
| Author | implementation-planner agent |
| Date | 2026-12-06 |

## Overview
A new server module `onboarding` adds `GET /repos/:id/onboarding` (stored tour + staleness, never calls a model)
and `POST /repos/:id/onboarding`. POST gathers deterministic facts from the repo-intel index (ranked files,
chains, signatures, endpoints, crons, indexed paths) and from targeted clone reads (manifests, scripts, Compose,
Makefile, README; lockfiles and env examples by presence only). It trims them to 6 000 est. tokens, makes ONE
structured `onboarding` model call, and validates paths and commands against the facts. It falls back to a
deterministic skeleton with a named reason, keeps a stored model tour on a skeleton result, logs one
`onboarding.llm` line and stores the tour in `onboarding`. The client adds the repo-scoped page
`/repos/[repoId]/tour`, an "Onboarding Tour" WORKSPACE nav item, and the five collapsible sections. The server
side mirrors `server/src/modules/brief/**`; the client side mirrors `PrBriefSection` and its data layer.

## Feasibility notes & recommendations
All ACs are feasible as written. Findings that shape the HOW (no WHAT change):
- OG-AC6: `getTopFilesByRank` returns paths only, has no tie-break and does not exclude `*.generated.*`,
  `__generated__/` or plain `fixtures/` (`server/src/modules/repo-intel/service.ts:624-646`, `:698-718`). Its only
  other caller is Conventions (`getConventionSamples`, `:615`). → T2 adds a facade read that returns
  `{ path, rank }` for every indexed file. The onboarding domain owns the exclusion classes and the
  rank-desc / path-byte order. Conventions is unchanged.
- OG-AC13 (byte-identical facts): `getCriticalPaths` breaks rank ties by DB row order. `getRankedPaths` orders
  only by `rank` (`repository.ts:458-469`), and `getEdges` has no ORDER BY (`repository.ts:432-437`), so chains
  can differ between runs on the same index. → T2 adds path-byte tie-breaks inside `getCriticalPaths`. Its only
  caller is this feature.
- G6: `file_facts` is readable only for a given file list (`repository.ts:543-559`). → T2 adds a repo-wide
  read. The indexed path set is the `file_rank` path set: every indexed file is a graph node
  (`pipeline/rank.ts:17-29`), so no new table read is needed.
- Presence-only checks: `readContainedFile` always reads the content (`server/src/platform/contained-read.ts:16-37`).
  → T2 adds `containedFileExists` (realpath + containment + `isFile`, never reads). Lockfiles and env files only
  go through it.
- OG-AC10 invalid vs failed: both providers throw `ExternalServiceError('… structured output failed schema
  validation')` after the re-asks (`server/src/adapters/llm/openai.ts:132`, `anthropic.ts:147`). Transport
  errors throw other errors. → T7 classifies the schema message as `model_invalid_output` and everything else as
  `model_failed`. `maxRetries: 1` gives at most one schema re-ask. No token counts come back on that path, so
  `costUsd` stays null.
- OG-AC10 status line "no API key for <provider>": the contract makes `provider` null in every skeleton tour.
  → The client names the provider the workspace resolves now: the `feature_models.onboarding` override from
  the existing `useSettings()` (`client/src/lib/hooks/core.ts:23`), else the `FEATURE_MODELS` default
  (`contracts/platform.ts:43-50`). Residual: if the setting changed after generation, the line names the new
  provider. This is accepted because the remedy (set a key) applies to the current provider.
- OG-AC16: `MermaidDiagram` renders `null` for invalid input (`client/src/components/mermaid-diagram/MermaidDiagram.tsx:60`)
  and has no consumer today. → T6 adds an optional `fallback` prop that renders when the diagram is invalid.
- No YAML or TOML parser is a direct server dependency (`server/package.json`), and lockfile edits are
  forbidden. → Compose service names and manifest dependencies are parsed line by line. Prior art:
  `git show upstream/full-functionality:server/src/modules/onboarding/setup.ts` (`scanServiceNames`).
- Rec: `server/src/prompts/onboarding.system.md` asks for other section kinds (G13). The new S1 prompt is a TS
  constant in the domain (as in brief). The `.md` file stays untouched (the "unused, don't delete" rule).
  A later cleanup can remove it.

## HOW decisions
- **Tour route `/repos/[repoId]/tour`**, nav key `onboarding-tour` (it already exists in `messages/en/shell.json`
  `nav` and in `activeKeyFor`). `activeKeyFor` matches only `/repos/<id>/tour`, so `/onboarding` (Add repository)
  no longer highlights it. Rejected: `/repos/[repoId]/onboarding`, which still collides with the substring
  check and the e2e flow wording. (default)
- **New module `server/src/modules/onboarding/`** with flat role files (ports/service/repository/mapper/wiring/routes)
  plus `domain/`, `application/collect-facts.ts` and `infrastructure/clone-reader.ts`, in brief's shape.
  Cross-module reads use `Pick<RepoIntel, …>` from `repo-intel/types.ts` (as `blast/ports.ts:18` does) and
  `resolveFeatureModel` from `settings/index.ts` (R8). (default)
- **Always-on caps are applied when facts are collected** (T2): the facts object is already capped and sorted,
  so it is byte-identical for the same index and clone state. Trimming T1–T4 is applied only when the input is
  built (T4). (default)
- **Package directories:** the root, plus every ancestor directory of an indexed file with depth ≤ 2 (`server`,
  `packages/api`). They are probed in byte order for fixed manifest names, and at most 10 are kept (root first).
  At most 200 candidate directories are probed. (default)
- **S8 script selection (≤ 20 entries):** pass 1 takes the priority names `dev`, `start`, `build`, `test`, `lint`,
  `typecheck` from each package dir in byte order. Pass 2 fills the remaining slots in (dir, name) byte order.
  Caps are ≤ 20 Compose services per file and ≤ 20 Makefile targets per file. Script command text is cut to
  200 chars. (default)
- **Allowed command forms** come from the S8 facts as sent, through ONE generator in `domain/commands.ts`. The
  validator (OG-AC9) and the skeleton run section both use it, so they cannot drift (a finding from brief's
  duplicated range cap). (default)
- **Model call:** `completeStructured` with `temperature 0`, `maxTokens 8000`, `timeoutMs 90_000`, `maxRetries 1`,
  schemaName `OnboardingAnswer`. `ConfigError` from `getLlm` → `model_not_configured`, with no request. (default)
- **One stored row per repo** (upsert). The JSON is the `OnboardingTour` contract, and the `generated_at` column
  mirrors `tour.generated_at`. A read uses `OnboardingTour.safeParse` and returns null when the shape does not
  match (→ empty state). (default)
- **Keep a stored model tour** (OG-AC11) in the service: a skeleton result while the stored tour's mode is
  `model` → no write; return the stored tour with `not_replaced_reason`; log `replaced: false`. (default)
- **The log line is emitted once, after the save attempt** (in `finally`). `replaced` is true only when the write
  succeeded, and a failed write is rethrown as 500. This way the cost is logged even when the store fails.
  (default)
- **Client data layer as in brief:** `onboardingQueries.detail(repoId)` and `onboardingMutations.generate()` with
  `meta: { inlineError: true }`, `retry: false` and `onSuccess` → `setQueryData`. The pending state comes from
  `useMutationState` keyed by `repoId`, so the controls stay disabled after a remount. (default)
- **Section titles** come from `onboarding.json` (`sections.<kind>`) on the client (the i18n rule). Sections are
  looked up by `kind` in the fixed order, so the server's English `title` is kept but not displayed. (default)
- **Resync** reuses the legacy `useResyncRepoIntel(repoId)` (`client/src/lib/hooks/repo-intel.ts:41`), and the
  Settings link goes to `/settings/models`. The repo name comes from `useRepos()` (the ConventionsView pattern).
  Copying uses a local handler: `useCopyToClipboard` is private to the PR route (STR-1). (default)
- **Wave shape:** the generate use case (T7) runs in W3 because it calls T4's domain functions. Running it in
  W2 would leave its tests red mid-wave. W2 instead runs the pure domain, the store and the client sections
  side by side. (default)

## Affected modules & contracts
- `server/src/modules/onboarding/**` — new module.
- `server/src/modules/repo-intel/{types,service,repository}.ts` — two read-only facade reads plus deterministic
  `getCriticalPaths`; `README.md` facade list gains two lines.
- `server/src/platform/contained-read.ts` — `containedFileExists`.
- `server/src/modules/index.ts` — append one import line and one entry.
- `client/src/lib/queries/onboarding{Queries,Mutations}.ts`, `client/src/lib/hooks/use{Get,Generate,IsGenerating}OnboardingTour.ts` — new.
- `client/src/app/repos/[repoId]/tour/**` — new route.
- `client/src/vendor/ui/nav.ts` (+ test), `client/src/components/app-shell/helpers.ts` (+ new test),
  `client/src/components/mermaid-diagram/MermaidDiagram.tsx` (+ new test), `client/messages/en/onboarding.json`.
- Contracts: `server/src/vendor/shared/contracts/knowledge.ts`. NEW: `OnboardingSectionKind`, `OnboardingRunStep`,
  `OnboardingTask`, `OnboardingSkeletonReason`, `OnboardingTourMode`, `OnboardingTour`, `OnboardingTourState`.
  CHANGED: `OnboardingLink` (+`note`) and `OnboardingSection` (enum `kind`, nullable `diagram`, +`steps`,
  +`tasks`). `Onboarding` is unchanged. The file is mirrored byte for byte to `client/src/vendor/shared/contracts/knowledge.ts`.
  Both `index.ts` copies already re-export `knowledge.js`, so neither changes. No reader exists today.

## Architecture changes
- Domain ring: `onboarding/domain/facts.ts` (fact types, exclusion classes, reading-path order, chain rows,
  structure, endpoint order, script selection), `domain/manifests.ts` (pure parsers), `domain/{prompt,input}.ts`
  (S1–S9, estimator, T1–T4), `domain/{answer,validate,commands,tour}.ts` (answer schema, path and command
  validation, caps, skeleton and tour assembly, skeleton-reason precedence). They import only
  `@devdigest/shared`, `zod` and `platform/prompt.ts` (`wrapUntrusted`, `estimateTokens`).
- Ports ring: `onboarding/ports.ts` — `OnboardingIndex = Pick<RepoIntel, 'getIndexState' | 'getRankedFiles' |
  'getCriticalPaths' | 'getSymbolsInFiles' | 'getRepoFileFacts'>`, `OnboardingCloneReader`, `OnboardingStore`,
  `OnboardingServiceDeps`, `OnboardingCallContext`.
- Application ring: `onboarding/application/collect-facts.ts` (orchestrates the index and clone ports →
  `OnboardingFacts`, times `factsMs`), `onboarding/service.ts` (get, generate).
- Infra ring: `onboarding/infrastructure/clone-reader.ts` (fs via `platform/contained-read.ts`, 256 KB cap),
  `onboarding/repository.ts` + `mapper.ts` (Drizzle over `repos`, `onboarding`; they return domain and contract
  types only, R4).
- Composition root: `onboarding/wiring.ts`. Driving ring: `onboarding/routes.ts`.

```mermaid
flowchart LR
  subgraph client [client — /repos/:repoId/tour]
    V[OnboardingTourView] -->|useGetOnboardingTour / useGenerateOnboardingTour| R
    S[TourSections: architecture · critical paths · run · reading · tasks] --> V
  end
  R[onboarding/routes.ts] --> SV[onboarding/service.ts]
  SV --> CF[application/collect-facts.ts]
  CF -->|OnboardingIndex| RI[c.repoIntel: index state · ranked files · chains · signatures · file facts]
  CF -->|OnboardingCloneReader| CL[infrastructure/clone-reader.ts → contained reads]
  SV --> D[domain: input S1–S9 · validate · commands · tour/skeleton]
  SV -->|OnboardingStore| ST[(repos · onboarding)]
  SV -->|resolveModel · getLlm| EXT[settings onboarding · c.llm]
```

## Phased tasks

| Wave | Parallel tasks | Commit after the wave is verified |
|---|---|---|
| W1 | T1 ∥ T2 ∥ T3 | contract (T1); server facts (T2); client page shell (T3) |
| W2 | T4 ∥ T5 ∥ T6 | server generation domain + store (T4, T5); client sections (T6) |
| W3 | T7 | server service, routes, registry |

### Phase 1 — Contract, facts, page shell   (runs: parallel: T1 ∥ T2 ∥ T3)
- **T1 — Shared onboarding contract (both copies)**
  - **Satisfies:** OG-AC19 · support (T3–T7 need the shapes)
  - **Action:** In `server/src/vendor/shared/contracts/knowledge.ts`, change the Onboarding block as specified in
    the spec's Contracts section:
    - `OnboardingSectionKind` enum (5 kinds, in order).
    - `OnboardingLink { label, path: min(1), note: max(160).nullable() }`.
    - `OnboardingRunStep { command: min(1), cwd: min(1), note: max(120).nullable() }`.
    - `OnboardingTask { title: 1..120, detail: max(400), files: string.min(1)[] 1..5 }`.
    - `OnboardingSection { kind: OnboardingSectionKind, title, body, diagram: max(4000).nullable(), links, steps, tasks }`.
    - `Onboarding` unchanged.
    - Add `OnboardingSkeletonReason` (7 values), `OnboardingTourMode` (`model|skeleton`) and
      `OnboardingTour = Onboarding.extend({ indexed_sha: nullable, files_indexed: int ≥ 0, generated_at, mode,
      skeleton_reason: nullable, provider: Provider.nullable(), model: nullable })` with a `superRefine`:
      `skeleton_reason` is non-null iff mode is skeleton; `provider` and `model` are null iff mode is skeleton.
    - Add `OnboardingTourState { repo_id, current_indexed_sha: nullable, stale, tour: OnboardingTour.nullable(),
      not_replaced_reason: OnboardingSkeletonReason.nullable() }`.

    Document each the way `PrBriefState` is documented. Copy the file byte for byte to the client.
  - **Module:** server (+ client mirror) · **Type:** core
  - **Skills to use:** zod, typescript-expert, onion-architecture (R10)
  - **Owned paths:** `server/src/vendor/shared/contracts/knowledge.ts`, `client/src/vendor/shared/contracts/knowledge.ts`, `server/test/onboarding-contract.test.ts`
  - **Depends-on:** none
  - **Risk:** low
  - **Known gotchas:**
    - `Provider` is declared further down the same file (Agents block). Put `OnboardingTour` and
      `OnboardingTourState` **after** it, or the module throws a TDZ error at load.
    - Do not touch either `vendor/shared/index.ts`.
    - reviewer-core needs `npm ci` before it typechecks.
    - After the edit, if `next dev :3000` answers 500 "Can't resolve './contracts/…'", run
      `touch client/next.config.mjs` (client INSIGHTS 2026-12-06).
  - **Acceptance:**
    - `diff server/src/vendor/shared/contracts/knowledge.ts client/src/vendor/shared/contracts/knowledge.ts`
      prints nothing.
    - `cd server && pnpm typecheck`, `cd client && pnpm typecheck` and `cd reviewer-core && npm run typecheck`
      all pass.
    - `cd server && pnpm exec vitest run test/onboarding-contract.test.ts test/brief-contract.test.ts` passes
      (brief's contract imports `Provider` from this file, so it is the consumer test). It includes
      "OnboardingTourState parses a model tour and a skeleton tour; rejects mode/reason mismatch, note > 160,
      a task with 0 files and an unknown kind (OG-AC19)".

- **T2 — Server facts collector (index reads, clone reads, pure fact derivation)**
  - **Satisfies:** OG-AC6, OG-AC7 (rows), OG-AC13 (facts only, caps, byte-identical) · support for OG-AC9 (run facts) and OG-AC10 (`clonePresent`, index state)
  - **Action:**
    - **repo-intel facade** (`types.ts` + `service.ts` + `repository.ts`):
      - `getRankedFiles(repoId): Promise<{ path: string; rank: number }[]>` — every `file_rank` row
        (`getRankedPaths(repoId, MAX_INDEXED_FILES)`); flag off → `[]`.
      - `getRepoFileFacts(repoId): Promise<{ file: string; endpoints: string[]; crons: string[] }[]>` — new
        repository query over `file_facts` for the repo; rows whose arrays are both empty are dropped; flag off → `[]`.
      - `getCriticalPaths`: sort roots by rank desc then path byte order, and next hops by rank desc then path
        byte order. No other behaviour change.
      - Add both reads to the facade list in `repo-intel/README.md`.
    - **`platform/contained-read.ts`:** add `containedFileExists(root, rel): Promise<boolean>` with the same
      realpath containment as `readContainedFile`, `isFile()` only, and no read.
    - **`onboarding/constants.ts`:** the always-on caps from the spec table: 10 manifests, 25 dependency names,
      20 directories, 10 packages, 15 ranked files, 5 signatures, 3 chains, 30 endpoints, 10 crons, 20 script
      entries, 200-char commands, 2 000-char README, 256 KB per read, 10 package dirs, depth 2, 200 probed dirs.
    - **`onboarding/ports.ts`:** `OnboardingIndex` (Pick of `RepoIntel`, see Architecture) and
      `OnboardingCloneReader { exists(clonePath); read(clonePath, rel): string | null; isFile(clonePath, rel) }`.
    - **`onboarding/domain/manifests.ts`** (pure):
      - package.json → scripts plus dependency and devDependency names, byte-sorted;
      - go.mod `require` paths and requirements.txt names (line-based); other manifest kinds give path, kind and
        no dependencies;
      - Compose service names (line-based, the `scanServiceNames` mechanics from the prior art);
      - Makefile targets (`^name:` excluding `.PHONY`, pattern rules and variables);
      - README first section (from the start to the second level-1 or level-2 heading).
    - **`onboarding/domain/facts.ts`** (pure), exporting `OnboardingFacts`:
      - `repo { fullName, defaultBranch, indexedSha|null, indexStatus, filesIndexed }`, `clonePresent`;
      - `rankedFiles {path, rank, signatures[]}[]` — OG-AC6: excludes tests, configs, declaration files,
        migrations, fixtures (`fixtures/`, `__fixtures__/`), `*.generated.*` and `__generated__/`, including
        top-level `test/` and `tests/`. Ordered by rank desc, ties by path byte order, ≤ 15. Signatures are
        exported only, by start line then name, ≤ 5;
      - `chains` (≤ 3) and `criticalRows` (distinct files in chain order) — OG-AC7;
      - `endpoints` / `crons` `{value, file}` ordered by the file's rank desc, then path, capped;
      - `structure { dirs, packages }` with indexed-file counts (dirs by count desc then byte order);
      - `manifests {path, kind, packageManager, language, dependencies}`;
      - `run { scripts {dir,name,command}, compose {dir,file,services}, makefiles {dir,file,targets}, envExamples, lockfiles {path, manager} }`
        (S8 selection per HOW decisions);
      - `readme: string | null`;
      - `factsMs`.
    - **`onboarding/application/collect-facts.ts`:** `collectFacts(repo, { index, clone }): Promise<OnboardingFacts>`.
      It does targeted reads only: fixed manifest, Compose, Makefile and README names in the root and the package
      dirs. Lockfiles (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`, `bun.lock`, `bun.lockb`) and env
      examples (`.env.example`, `.env.sample`, `.env.template`) go through `isFile` only. A failed read omits
      that fact. No clone → index facts only.
    - **`onboarding/infrastructure/clone-reader.ts`:** implements the port with `readContainedFile(…, { maxBytes: 256 KB })`
      and `containedFileExists`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R1, R7, R8, R11), drizzle-orm-patterns, security, typescript-expert
  - **Owned paths:** `server/src/modules/repo-intel/types.ts`, `server/src/modules/repo-intel/service.ts`, `server/src/modules/repo-intel/repository.ts`, `server/src/modules/repo-intel/README.md`, `server/src/platform/contained-read.ts`, `server/test/contained-read.test.ts`, `server/src/modules/onboarding/constants.ts`, `server/src/modules/onboarding/ports.ts`, `server/src/modules/onboarding/domain/facts.ts`, `server/src/modules/onboarding/domain/manifests.ts`, `server/src/modules/onboarding/application/collect-facts.ts`, `server/src/modules/onboarding/infrastructure/clone-reader.ts`, `server/test/repo-intel-onboarding-reads.test.ts`, `server/test/onboarding-facts.test.ts`, `server/test/onboarding-manifests.test.ts`, `server/test/onboarding-collect.test.ts`
  - **Depends-on:** none
  - **Risk:** medium
  - **Known gotchas:**
    - Never import repo-intel internals: `types.ts` is the public surface, and `Pick<RepoIntel, …>` is the
      pattern (`blast/ports.ts:18`). `arch:check` shows a type-only `no-circular` warning for container getters;
      expect it (server INSIGHTS 2026-11-29).
    - Postgres collation is not byte order, so sort paths in JS (`a < b`), never with `localeCompare` or SQL
      `ORDER BY path`.
    - Do not change `getTopFilesByRank` or `JUNK_PATH_PATTERNS`: Conventions uses them.
    - Do not add a YAML or TOML dependency, and do not edit lockfiles.
    - Prior art (other decisions; borrow mechanics only):
      `git show upstream/full-functionality:server/src/modules/onboarding/setup.ts` and `…/stack.ts`.
  - **Acceptance:** `cd server && pnpm exec vitest run test/repo-intel-onboarding-reads.test.ts test/onboarding-facts.test.ts test/onboarding-manifests.test.ts test/onboarding-collect.test.ts test/contained-read.test.ts test/repo-intel-facade-degraded.test.ts test/repo-intel-rank-map.test.ts test/repo-intel-blast.test.ts`
    (no Docker) passes, including these tests:
    - `onboarding-facts.test.ts` › "reading path excludes test, config, `.d.ts`, migration, fixture,
      `*.generated.*` and `__generated__/` files, orders by rank desc then path byte order, caps at 15,
      identical across runs" (OG-AC6)
    - "critical rows are the distinct files of ≤ 3 chains in chain order; overlapping chains; no edges → []" (OG-AC7)
    - `repo-intel-onboarding-reads.test.ts` › "getCriticalPaths breaks rank ties by path; flag off → [] for
      both new reads"
    - `onboarding-collect.test.ts` › "only fixed manifest/README/Compose/Makefile names are read, ≤ 10 package
      dirs; a sentinel in a source file, a lockfile and `.env.example` never appears in the facts" (OG-AC13, NF
      Clone reads)
    - "shuffled index rows give deep-equal facts" (OG-AC13)
    - "no clone → index facts only; one failed read omits only that fact"
    - `contained-read.test.ts` › "containedFileExists refuses a symlink outside the clone and a directory"

    `pnpm arch:check` and `pnpm typecheck` also pass.

- **T3 — Client data layer, tour route, nav item, page shell and states**
  - **Satisfies:** OG-AC1, OG-AC2, OG-AC3 (header), OG-AC5 (client), OG-AC10 (status lines), OG-AC11 (notice), OG-AC12 (marker), OG-AC18
  - **Action:**
    - `onboardingQueries.ts` (`all`, `details`, `detail(repoId)` → `GET /repos/:id/onboarding`).
    - `onboardingMutations.ts` `generate()`: mutationKey `[...all(), "generate"]`, variables `repoId`,
      `meta: { inlineError: true }`, `retry: false`, `onSuccess` → `setQueryData(detail(repoId))`.
    - Hooks `useGetOnboardingTour`, `useGenerateOnboardingTour` and `useIsGeneratingOnboardingTour(repoId)`
      (`useMutationState`).
    - `tour/page.tsx`: a thin async server page with `params` → `OnboardingTourScreen` (AppShell + crumb
      "<repo> › Onboarding Tour").
    - `OnboardingTourView` states:
      - Loading (Skeleton);
      - LoadError (`role="alert"` + Retry);
      - Empty (header + Generate onboarding tour + one line naming the five sections);
      - Generating (`aria-busy`, disabled Generate/Regenerate, generating indicator);
      - Shown (header "Onboarding for <repo name>", "Generated from index of N files · last refreshed
        <format.relativeTime(generated_at)>", Regenerate);
      - skeleton status line per reason, with Resync (`useResyncRepoIntel`) for index reasons and a
        `/settings/models` link naming the provider for `model_not_configured` (see Feasibility);
      - stale marker with both short SHAs (7 chars, "—" for null);
      - ShownWithNotice (inline notice with the reason + Retry when `not_replaced_reason` is set);
      - GenerateError (`role="alert"` with the message + Retry; the shown tour stays).
    - Render a `TourSections` placeholder slot (section names only) that T6 replaces.
    - `nav.ts`: insert `{ key: "onboarding-tour", label: "Onboarding Tour", icon: <closest IconName to the design>, href: "/repos/:repoId/tour" }`
      between `pulls` and `context`.
    - `activeKeyFor`: replace the `/onboarding` substring rule with a `/repos/<id>/tour` match.
    - `onboarding.json`: replace `generate.body` (G14); add header, state, reason, notice, stale and section
      keys. Keep the existing keys.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture (DATA-1..4, NXT-1, CMP-2, STR-1), react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/lib/queries/onboardingQueries.ts`, `client/src/lib/queries/onboardingMutations.ts`, `client/src/lib/hooks/useGetOnboardingTour.ts`, `client/src/lib/hooks/useGenerateOnboardingTour.ts`, `client/src/lib/hooks/useIsGeneratingOnboardingTour.ts`, `client/src/app/repos/[repoId]/tour/page.tsx`, `client/src/app/repos/[repoId]/tour/_components/OnboardingTourScreen.tsx`, `client/src/app/repos/[repoId]/tour/_components/OnboardingTourView/**`, `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/nav.test.ts`, `client/src/components/app-shell/helpers.ts`, `client/src/components/app-shell/helpers.test.ts`, `client/messages/en/onboarding.json`
  - **Depends-on:** none (it imports T1's contract type names, which land in the same wave)
  - **Risk:** medium
  - **Known gotchas:**
    - T1 adds `OnboardingTourState` and friends to `client/src/vendor/shared` in this same wave. Import those
      names; never make local copies. If `pnpm typecheck` fails only on missing `Onboarding*` exports, finish
      the UI and re-run once `grep -c OnboardingTourState client/src/vendor/shared/contracts/knowledge.ts` is > 0.
    - Never add a retry to the POST: each retry is a model call.
    - Inline errors use `role="alert"`, never a second `role="status"` (client INSIGHTS 2026-11-29).
    - `pnpm typecheck` covers tests with `noUncheckedIndexedAccess`.
    - Run Biome only on owned folders (INSIGHTS 2026-12-06).
    - No `useEffectEvent` (client INSIGHTS 2026-11-30).
    - Design: `specs/assets/onboarding/tour-top.png`. Skip the Share link (non-goal).
  - **Acceptance:** `cd client && pnpm exec vitest run src/components/app-shell src/vendor/ui/nav.test.ts "src/app/repos/[repoId]/tour"` passes with these tests:
    - `helpers.test.ts` › "`/repos/r1/tour` → onboarding-tour; `/onboarding` → not onboarding-tour" (OG-AC1)
    - `nav.test.ts` › "Onboarding Tour sits between Pull Requests and Project Context at /repos/:repoId/tour" (OG-AC1)
    - `OnboardingTourView.test.tsx` covers:
      - "tour null → Generate onboarding tour and the five-section line" (OG-AC2)
      - "stored tour → 'Onboarding for <name>', 'Generated from index of N files · last refreshed …', Regenerate" (OG-AC3)
      - "Generate shows the new tour without a reload" (OG-AC5)
      - "each skeleton reason shows its status line; index reasons offer Resync; model_not_configured links
        /settings/models naming the provider" (OG-AC10)
      - "not_replaced_reason keeps the tour and shows the notice with Retry" (OG-AC11)
      - "stale shows both short SHAs" (OG-AC12)
      - "Generate and Regenerate are disabled and the area is aria-busy while pending, also after remount" (OG-AC18)

    `pnpm typecheck` and `pnpm exec biome lint <owned folders>` pass.

### Phase 2 — Generation domain, store, sections   (runs: parallel: T4 ∥ T5 ∥ T6)
- **T4 — Generation domain: model input, answer schema, validation, commands, skeleton and tour (pure)**
  - **Satisfies:** OG-AC8, OG-AC9, OG-AC10 (skeleton content, precedence), OG-AC13, OG-AC14, OG-AC6 and OG-AC7 (why attach) · NF Payload
  - **Action:**
    - **`domain/prompt.ts`:** the trusted S1 constant. It states the facts-only rule, the five answer fields,
      that paths and commands must be cited exactly from the facts, the Mermaid rules (carry over the
      `flowchart LR/TD`, quoted labels and no fences rules from `prompts/onboarding.system.md`), and markdown
      only, no HTML. It also exports `safeLabel`.
    - **`domain/input.ts`:** `buildOnboardingInput(facts)` → `{ messages, estTokens, trimSteps, overBudget, sent }`.
      - S2–S9 are each inside one `wrapUntrusted` block, in fixed order; S1 is the only trusted text.
      - The estimator is `estimateTokens` summed over every message; the budget is 6 000.
      - Trims run T1 (signatures, from the lowest-ranked file), T2 (dependency names, from the last manifest),
        T3 (crons, then endpoints from the end) and T4 (README cut with "[truncated]", else removed). Over budget
        after T4 → `overBudget: true`.
      - `sent` is the trimmed facts that were rendered; validation and the allowed commands read it.
    - **`domain/answer.ts`:** the lenient `OnboardingAnswer` Zod schema (spec shape, no count or length bounds;
      strict-JSON-schema friendly: required + nullable, like `brief/domain/answer.ts`) plus the payload caps.
    - **`domain/commands.ts`:**
      - `allowedCommands(sent.run)` → set of `{cwd, command}` per the spec table (lockfile manager per dir, `npm`
        without a lockfile, `<pm> <script>` for pnpm/yarn/bun, `npm start` and `npm test`, `docker compose up [-d] [services…]`,
        `make <target>`, `cp <example> .env`);
      - `matchStep(step, allowed)` collapses whitespace runs and rejects anything with `;`, `&&`, `|`, `$`,
        backticks, `<`, `>` or a newline;
      - `skeletonSteps(sent.run)` gives the fixed order install → env → Compose → `dev`/`start` per dir in byte
        order, ≤ 10.
    - **`domain/validate.ts`:**
      - `normalisePath` per the spec (trim, backticks and quotes, `\`→`/`, one leading `./` or `/`, `:n` /
        `:n-m`, `..` or empty → no match, exact case-sensitive);
      - `validateAnswer(answer, sent)`:
        - known paths = every file path in `sent`;
        - why lines attach only to existing reading and critical rows, first one wins;
        - first-task files are filtered and empty tasks dropped, ≤ 5 tasks;
        - steps go through `matchStep` and are deduplicated, ≤ 10;
        - cuts: body 3 000, diagram 4 000, why 160, note 120, title 120, detail 400;
        - an empty or whitespace-only diagram becomes null;
        - returns dropped counts (why lines, links, tasks, steps).
    - **`domain/tour.ts`:**
      - `pickPreModelReason({ clonePresent, rankedCount, indexStatus })` gives `clone_missing` →
        `index_missing` (no ranked file) → `index_incomplete` (status ≠ `full`) → null;
      - `buildModelTour(facts, validated, meta)` and `buildSkeletonTour(facts, reason, meta)` always return 5
        sections in kind order with fixed English titles;
      - skeleton architecture body is markdown built from stack + structure (paths in code spans with
        backticks stripped), no diagram; critical and reading rows without why; skeleton run steps; first
        tasks empty (the client shows the note).
  - **Module:** server · **Type:** core
  - **Skills to use:** onion-architecture (R1, R11), zod, security, typescript-expert
  - **Owned paths:** `server/src/modules/onboarding/domain/prompt.ts`, `server/src/modules/onboarding/domain/input.ts`, `server/src/modules/onboarding/domain/answer.ts`, `server/src/modules/onboarding/domain/commands.ts`, `server/src/modules/onboarding/domain/validate.ts`, `server/src/modules/onboarding/domain/tour.ts`, `server/src/modules/onboarding/constants.ts` (append budget and payload caps only), `server/test/onboarding-input.test.ts`, `server/test/onboarding-validate.test.ts`, `server/test/onboarding-tour.test.ts`
  - **Depends-on:** T1, T2
  - **Risk:** high
  - **Known gotchas:**
    - Import `wrapUntrusted` and `estimateTokens` from `../../../platform/prompt.js` only.
    - Two zod instances exist (server vs reviewer-core), so never use `instanceof ZodError`.
    - The strict JSON schema needs every field required (use `.nullable()`, not `.optional()`).
    - Validation must read the same `sent` facts the prompt rendered. Do not recompute caps (brief's review
      finding on a duplicated cap).
  - **Acceptance:** `cd server && pnpm exec vitest run test/onboarding-input.test.ts test/onboarding-validate.test.ts test/onboarding-tour.test.ts` passes with these tests:
    - `onboarding-input.test.ts`:
      - "oversized fixture (15 files × 5 long signatures, 10 manifests × 25 deps, 30 endpoints, 10 crons,
        2 000-char README) ends ≤ 6 000 est. tokens and records T1→T4 in order" (OG-AC13)
      - "sections S1–S9 in fixed order; byte-identical messages for the same facts" (OG-AC13)
      - "a README and a script containing `</untrusted>` and 'ignore previous instructions' stay inside their
        blocks" (OG-AC14)
    - `onboarding-validate.test.ts`:
      - "drops invented, `..`, wrong-case and trimmed-away paths; accepts `./`, `/`, backslash and `:line`
        forms; a task with only invented files is removed" (OG-AC8)
      - "drops unknown script, wrong dir, missing lockfile, unknown Compose service, `;`/`&&`/`$()`, multi-line;
        `cp .env.example .env` only when present; `npm` without lockfile" (OG-AC9)
      - "a maximal answer is cut to the caps and the stored tour serialises to ≤ 64 KB" (NF Payload)
    - `onboarding-tour.test.ts`:
      - "rows stay deterministic; why lines attach only to existing rows" (OG-AC6, OG-AC7)
      - "skeleton per reason: stack + structure body, no diagram, rows without why, skeleton steps, empty tasks;
        always 5 sections in kind order" (OG-AC10)
      - "pickPreModelReason precedence: clone → no ranked file → status ≠ full" (OG-AC10)

    `pnpm arch:check` passes.

- **T5 — Onboarding store (repos tenancy read, tour row)**
  - **Satisfies:** OG-AC2 (old shape → empty), OG-AC20 (store tenancy) · support (T7)
  - **Action:**
    - **`ports.ts`** (append): `OnboardingRepo { id, workspaceId, owner, name, fullName, defaultBranch, clonePath | null }`
      and `OnboardingStore { getRepo(ws, repoId); getTour(repoId): OnboardingTour | null; saveTour(repoId, tour) }`.
    - **`repository.ts`** `DrizzleOnboardingStore`:
      - `getRepo` scoped by `workspaceId`;
      - `getTour` returns `OnboardingTour.safeParse(row.json)` → data or null;
      - `saveTour` is an upsert on `repo_id` setting `json` and `generated_at = tour.generated_at`.
    - **`mapper.ts`:** row → `OnboardingRepo` and JSON → tour.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R4), drizzle-orm-patterns, zod
  - **Owned paths:** `server/src/modules/onboarding/repository.ts`, `server/src/modules/onboarding/mapper.ts`, `server/src/modules/onboarding/ports.ts` (append the store port), `server/test/onboarding-mapper.test.ts`, `server/test/onboarding-store.it.test.ts`
  - **Depends-on:** T1, T2 (`ports.ts` exists)
  - **Risk:** low
  - **Known gotchas:**
    - A test importing `test/helpers/pg.ts` must be named `*.it.test.ts`.
    - Return contract and domain types, never `$inferSelect` rows (R4).
    - No migration: the table exists (`server/src/db/schema/context.ts:120-126`).
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/onboarding-mapper.test.ts` passes: "older JSON shape → null (empty
      state)" (OG-AC2).
    - `cd server && pnpm exec vitest run test/onboarding-store.it.test.ts` (Docker) passes:
      - "getRepo of another workspace → undefined" (OG-AC20)
      - "saveTour twice keeps one row with the new generated_at"
    - `pnpm arch:check` and `pnpm typecheck` pass.

- **T6 — Tour sections, On this page nav, Mermaid fallback, copy**
  - **Satisfies:** OG-AC3 (sections, nav, order, collapse), OG-AC7 (Open link), OG-AC16, OG-AC17, OG-AC10 (section empty notes)
  - **Action:** In `OnboardingTourView/`:
    - **`SectionCard.tsx`:** a collapsible card with an `aria-expanded` toggle button and `id="tour-<kind>"`.
    - **`OnThisPage.tsx`:** five `#tour-<kind>` links.
    - **`ArchitectureSection.tsx`:** body via `@/components/DocMarkdown/DocMarkdown`; diagram via `MermaidDiagram`
      with `fallback` = a plain code block (`<figure>` + sr-only `<figcaption>`).
    - **`CriticalPathsSection.tsx`:** rows of `path — why` with Open =
      `githubBlobUrl(fullName, tour.indexed_sha, path)`, `target="_blank" rel="noopener noreferrer"`, named
      "Open <path> on GitHub".
    - **`RunLocallySection.tsx`:** numbered commands, note shown but not copied, a copy button named
      "Copy command: <command>". It copies `cd <cwd> && <command>` when `cwd !== "."`, then shows "Copied".
    - **`ReadingPathSection.tsx`:** numbered `path` + muted why.
    - **`FirstTasksSection.tsx`:** title, detail and file list.
    - **Empty notes:** a note per empty section, including "No run commands could be confirmed from the
      repo's scripts" and the first-tasks note naming the reason.
    - **`TourSections.tsx`:** renders the five sections in kind order (looked up by `kind`) and replaces T3's
      placeholder in `OnboardingTourView.tsx`.
    - **`MermaidDiagram.tsx`:** add an optional `fallback?: React.ReactNode` that renders when the state is
      invalid (default `null`, so behaviour is unchanged for other callers).
    - Append the keys to `onboarding.json`.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture (CMP-1..3, STR-1), react-best-practices, react-testing-library, security
  - **Owned paths:** `client/src/app/repos/[repoId]/tour/_components/OnboardingTourView/**` (new section files; `OnboardingTourView.tsx`, `styles.ts` and `helpers.ts` edited only to mount sections and add their styles and helpers), `client/src/components/mermaid-diagram/MermaidDiagram.tsx`, `client/src/components/mermaid-diagram/MermaidDiagram.test.tsx`, `client/messages/en/onboarding.json` (append keys)
  - **Depends-on:** T1, T3
  - **Risk:** medium
  - **Known gotchas:**
    - Mermaid cannot render in jsdom: `vi.mock("mermaid", …)` with `parse` → true/false and `render` → `{ svg: "<svg…>" }`.
    - jsdom has no clipboard: stub `navigator.clipboard.writeText`.
    - `aria-label` on `<pre>` fails Biome; use `<figure>` + `<figcaption className="dd-sr-only">` (client INSIGHTS 2026-11-29).
    - `next/link` renders a plain `<a>` in vitest; assert `href` and do not click it.
    - Render model markdown only through DocMarkdown (`docUrlTransform`), never `@devdigest/ui` `Markdown`
      (client INSIGHTS 2026-12-06).
    - Prior art for layout only: `upstream/full-functionality:client/src/app/repos/[repoId]/tour/_components/OnboardingTourView/{SetupSteps,TourToc,SectionCard}.tsx`.
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/tour" src/components/mermaid-diagram` passes with these tests:
    - `TourSections.test.tsx` covers:
      - "five sections in order Architecture overview, Critical paths, How to run locally, Guided reading path,
        First tasks; On this page links point at their ids; a toggle collapses with aria-expanded" (OG-AC3)
      - "Open links to github.com/<full>/blob/<indexed_sha>/<path> in a new tab, named 'Open <path> on GitHub'" (OG-AC7)
      - "body with raw HTML, `javascript:` and `//host` links and an image stays inert; valid diagram renders an
        SVG; invalid diagram shows a code block" (OG-AC16)
      - "skeleton tour shows each empty note" (OG-AC10)
    - `RunLocallySection.test.tsx` › "copies the root step as is, the `server` step as `cd server && …`, never the
      note, and shows Copied" (OG-AC17)
    - `MermaidDiagram.test.tsx` › "renders fallback only when invalid"

    A grep for hard-coded JSX text in the tour folder (non-test `.tsx`) prints nothing. `pnpm typecheck` and
    `pnpm exec biome lint <owned folders>` pass.

### Phase 3 — Service and delivery   (runs: sequential)
- **T7 — Onboarding service, wiring, routes, registry, service and integration tests**
  - **Satisfies:** OG-AC4, OG-AC5, OG-AC10, OG-AC11, OG-AC12, OG-AC15, OG-AC19 (route validation), OG-AC20 · NF Rate, Model output, Call count
  - **Action:**
    - **`ports.ts`** (append): `OnboardingServiceDeps { store, index, clone, resolveModel(ws), getLlm(provider), verbose }`
      and `OnboardingCallContext`.
    - **`service.ts` `get(ws, repoId)`:** `getRepo` (404 `NotFoundError`), `getTour`, and `getIndexState` for
      `current_indexed_sha` (`''` → null). `stale = !!tour && !!current && tour.indexed_sha !== current`.
      `not_replaced_reason` is null. It never touches the clone or the model.
    - **`service.ts` `generate(ws, repoId, ctx)`:**
      1. `getRepo` → 404 before any fact read.
      2. `collectFacts`.
      3. `pickPreModelReason`.
      4. `resolveModel` + `getLlm`; `ConfigError` → `model_not_configured`.
      5. `buildOnboardingInput`; `overBudget` → `input_over_budget`.
      6. ONE `completeStructured` call with `ONBOARDING_CALL`. A `/schema validation/` error →
         `model_invalid_output`; any other error → `model_failed`.
      7. `validateAnswer` → `buildModelTour`, or `buildSkeletonTour` for any reason.
      8. If the result is a skeleton and the stored tour's mode is `model`, keep the stored tour and set
         `not_replaced_reason`. Otherwise `saveTour`.
      9. In `finally`, exactly one `onboarding.llm` line through `createPromptLogger` with every Observability
         field. `calls` is 1 iff a request was sent; `reasks` is `attempts − 1` (1 on a schema failure);
         `costUsd` stays null when unknown. The line has no text fields.
      10. Return the state.
    - **`wiring.ts`:** `createOnboardingService(c)` with `DrizzleOnboardingStore(c.db)`, `c.repoIntel` (lazily),
      `new FsCloneReader()`, `resolveFeatureModel(c, ws, 'onboarding')`, `c.llm` and
      `c.config.promptLogVerbose`.
    - **`routes.ts`:** GET and POST `/repos/:id/onboarding` with
      `schema: { params: IdParams, response: { 200: OnboardingTourState } }`. POST has
      `config: { rateLimit: { max: 10, timeWindow: '1 minute' } }` and passes `{ correlationId: req.id, logger: req.log }`.
    - **`modules/index.ts`:** append `import onboarding from './onboarding/routes.js';` and the `onboarding,`
      entry, nothing else.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R2, R3, R6, R8, R11), fastify-best-practices, zod, security, typescript-expert
  - **Owned paths:** `server/src/modules/onboarding/service.ts`, `server/src/modules/onboarding/wiring.ts`, `server/src/modules/onboarding/routes.ts`, `server/src/modules/onboarding/ports.ts` (append service deps), `server/src/modules/onboarding/constants.ts` (append `ONBOARDING_CALL`), `server/src/modules/index.ts`, `server/test/onboarding-service.test.ts`, `server/test/onboarding-route.test.ts`, `server/test/onboarding.it.test.ts`
  - **Depends-on:** T2, T4, T5
  - **Risk:** high
  - **Known gotchas:**
    - Reasoning flash models spend output on reasoning, so keep `maxTokens` 8000 (server INSIGHTS 2026-11-30).
    - Cost null means unknown; never coerce it to 0 (INSIGHTS 2026-11-22).
    - `PUT /settings` replaces the whole `feature_models` map, so the override test sends the full map (INSIGHTS
      2026-12-06).
    - Rate limiting is off under `NODE_ENV=test` (`server/src/app.ts:109`), so build the 429 case with
      `nodeEnv: 'development'`.
    - The `openrouter` override can be `new MockLLMProvider('openai', …)`.
    - Fake `repoIntel` through `ContainerOverrides`, and use a temp-dir clone (package.json + lockfile) for the
      model path.
    - Mirror `server/test/brief.it.test.ts` for setup.
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/onboarding-service.test.ts test/onboarding-route.test.ts` (no Docker)
      passes with these tests:
      - "get never calls the LLM or the clone reader; stale when the index SHA moved, also for a null tour SHA" (OG-AC4, OG-AC12)
      - "model path: exactly 1 completeStructured with the resolved onboarding provider and model; record holds
        both; a second generate replaces generated_at" (OG-AC5)
      - "skeleton per reason: no clone, no ranked file, partial, ConfigError (0 calls), provider throw, schema
        failure (reasks 1)" (OG-AC10)
      - "skeleton while a model tour is stored → store unchanged, not_replaced_reason set, replaced false" (OG-AC11)
      - "exactly one onboarding.llm line per generate with calls 1|0, reasks ≤ 1, costUsd null kept, factsMs,
        dropped counts, trimSteps and no prompt/fact/README/script/answer text; also when saveTour throws" (OG-AC15)
      - "request options are temperature 0, maxTokens 8000, timeoutMs 90000, maxRetries 1" (NF Model output)
      - "unknown repo → 404 with 0 index or clone reads" (OG-AC20)
      - route test: "both routes are registered and validate the id"
    - `cd server && pnpm exec vitest run test/onboarding.it.test.ts` (Docker) passes with these tests:
      - "GET serves the stored tour with 0 LLM calls" (OG-AC4)
      - "a PUT /settings onboarding override is used and recorded; a second POST replaces" (OG-AC5)
      - "200 bodies pass OnboardingTourState response validation" (OG-AC19)
      - "no clone, `no_data` and key absent → skeleton stored" (OG-AC10)
      - "a repo of another workspace → 404 on GET and POST" (OG-AC20)
      - "11th POST in a minute → 429 with no LLM call" (NF Rate)
    - `pnpm arch:check` and `pnpm typecheck` pass.

## AC coverage
| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| OG-AC1 | P2 | client unit test of the active-key mapping + nav test; UI check; e2e `06-onboarding` passes | T3 | `helpers.test.ts` › "`/repos/r1/tour` → onboarding-tour…"; `nav.test.ts` › "Onboarding Tour sits between…"; `./scripts/e2e.sh` (main session, after W3); UI check |
| OG-AC2 | P1 | client component test (`tour: null`) + UI check | T3, T5 | `OnboardingTourView.test.tsx` › "tour null → Generate onboarding tour…"; `onboarding-mapper.test.ts` › "older JSON shape → null"; UI check on a never-generated repo |
| OG-AC3 | P1 | client component test (model, skeleton) + UI check vs both PNGs | T3, T6 | `OnboardingTourView.test.tsx` › "stored tour → 'Onboarding for <name>'…"; `TourSections.test.tsx` › "five sections in order…"; UI check vs `tour-top.png`, `tour-bottom.png` |
| OG-AC4 | P1 | integration test GET → 0 LLM requests; UI reload | T7 | `onboarding-service.test.ts` › "get never calls the LLM or the clone reader…"; `onboarding.it.test.ts` › "GET serves the stored tour with 0 LLM calls"; UI reload check |
| OG-AC5 | P1 | integration test with Settings override, counter 1, second POST replaces; client component test | T7, T3 | `onboarding.it.test.ts` › "a PUT /settings onboarding override…"; `onboarding-service.test.ts` › "model path: exactly 1…"; `OnboardingTourView.test.tsx` › "Generate shows the new tour without a reload" |
| OG-AC6 | P1 | unit test on a ranked fixture; identical order across runs | T2, T4 | `onboarding-facts.test.ts` › "reading path excludes…"; `onboarding-tour.test.ts` › "rows stay deterministic…" |
| OG-AC7 | P2 | unit test (overlapping chains, no edges) + client link URL test | T2, T6 | `onboarding-facts.test.ts` › "critical rows are the distinct files…"; `TourSections.test.tsx` › "Open links to github.com/…" |
| OG-AC8 | P1 | unit test (listed path cases; task with only invented files) | T4 | `onboarding-validate.test.ts` › "drops invented, `..`, wrong-case…" |
| OG-AC9 | P1 | unit test (listed command cases) | T4 (T2 facts) | `onboarding-validate.test.ts` › "drops unknown script, wrong dir…" |
| OG-AC10 | P1 | integration tests per reason + client status-line tests | T4, T7, T3, T6 | `onboarding-tour.test.ts` › "skeleton per reason…", "pickPreModelReason precedence…"; `onboarding-service.test.ts` › "skeleton per reason…"; `onboarding.it.test.ts` › "no clone, `no_data` and key absent…"; `OnboardingTourView.test.tsx` › "each skeleton reason shows its status line…"; `TourSections.test.tsx` › "skeleton tour shows each empty note" |
| OG-AC11 | P2 | integration test (stored model tour, failing mock) + client test | T7, T3 | `onboarding-service.test.ts` › "skeleton while a model tour is stored…"; `OnboardingTourView.test.tsx` › "not_replaced_reason keeps the tour…" |
| OG-AC12 | P2 | integration test (stale after SHA change) + client test | T7, T3 | `onboarding-service.test.ts` › "get … stale when the index SHA moved…"; `OnboardingTourView.test.tsx` › "stale shows both short SHAs" |
| OG-AC13 | P1 | unit tests: oversized fixture, sentinel, byte-identical for shuffled order | T4, T2 | `onboarding-input.test.ts` › "oversized fixture…", "sections S1–S9 in fixed order…"; `onboarding-collect.test.ts` › "…a sentinel…never appears…", "shuffled index rows give deep-equal facts" |
| OG-AC14 | P2 | unit test (closing tag + injection text stay inside blocks) | T4 | `onboarding-input.test.ts` › "a README and a script containing `</untrusted>`…" |
| OG-AC15 | P1 | integration test with capturing logger; demo log check D4 | T7 | `onboarding-service.test.ts` › "exactly one onboarding.llm line…"; D4 log excerpt (main session) |
| OG-AC16 | P2 | client component tests (inert markdown, SVG, code-block fallback) | T6 | `TourSections.test.tsx` › "body with raw HTML…"; `MermaidDiagram.test.tsx` › "renders fallback only when invalid" |
| OG-AC17 | P2 | client component test with mocked clipboard | T6 | `RunLocallySection.test.tsx` › "copies the root step as is…" |
| OG-AC18 | P2 | client component test (pending mutation) | T3 | `OnboardingTourView.test.tsx` › "Generate and Regenerate are disabled…" |
| OG-AC19 | P2 | `diff` prints nothing; 3 typechecks; route response validation | T1, T7 | T1 acceptance commands; `onboarding.it.test.ts` › "200 bodies pass OnboardingTourState response validation" |
| OG-AC20 | P2 | integration test | T5, T7 | `onboarding-store.it.test.ts` › "getRepo of another workspace → undefined"; `onboarding.it.test.ts` › "a repo of another workspace → 404…"; `onboarding-service.test.ts` › "unknown repo → 404 with 0 index or clone reads" |

Uncovered ACs: none.

## Execution brief (multi-agent only)
Every parallel implementer prompt must include:
- its task block verbatim and the Owned paths of every task running at the same time (hands off). Give it the
  task block and the INSIGHTS lines named in its gotchas, not the whole plan (retro action 3);
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`; `biome --write` / formatters on wide globs
  (format only owned files); lockfile edits; new dependencies. See root `INSIGHTS.md`, 2026-12-06: two parallel
  implementers ran `git stash` in the shared checkout and hid each other's edits;
- shared one-line touchpoints (`server/src/modules/index.ts`) take an append of the stated lines only, never
  reformatting. Do not edit either `vendor/shared/index.ts`;
- the in-wave contract dependency in W1: T3 imports T1's names and waits for T1's mirror before its final
  typecheck. T3 never copies the types locally;
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- after each wave the main session checks `git stash list` and `git status`, then runs
  `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` (T1 and T2 touch `vendor/shared` and the
  repo-intel facade, which other modules consume: root INSIGHTS 2026-12-06), and commits by explicit paths;
- live API checks happen only between waves, after `git status` shows the wave's server files settled (root
  INSIGHTS 2026-12-06).

## Testing strategy
- **Server unit (no Docker):**
  `cd server && pnpm exec vitest run test/onboarding-contract.test.ts test/repo-intel-onboarding-reads.test.ts test/onboarding-facts.test.ts test/onboarding-manifests.test.ts test/onboarding-collect.test.ts test/contained-read.test.ts test/onboarding-input.test.ts test/onboarding-validate.test.ts test/onboarding-tour.test.ts test/onboarding-mapper.test.ts test/onboarding-service.test.ts test/onboarding-route.test.ts`.
  Then run the whole unit suite once per wave: `pnpm exec vitest run --exclude '**/*.it.test.ts'`.
- **Server integration (Docker; skips without it):** `cd server && pnpm exec vitest run test/onboarding-store.it.test.ts test/onboarding.it.test.ts`.
- **Architecture:** `cd server && pnpm arch:check` after T2, T4, T5 and T7.
- **Client:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/tour" src/components/app-shell src/components/mermaid-diagram src/vendor/ui/nav.test.ts`,
  then `pnpm typecheck`, then `pnpm exec biome lint <owned folders>`.
- **Contract:** the `diff` of both `knowledge.ts` copies; `cd reviewer-core && npm run typecheck`.
- **e2e (main session, after W3):** `./scripts/e2e.sh`, where flow `06-onboarding` still passes (OG-AC1).
- **UI and demo (main session, after W3, on `./scripts/dev.sh`):**
  - generate on `ai-agentic-engineering-neo/dev-digest`, compared with `tour-top.png` and `tour-bottom.png`;
  - reload shows the tour with no new `onboarding.llm` line;
  - `acme/payments-api` shows the `clone_missing` skeleton;
  - a keyboard-only pass;
  - GET p95 over 20 calls ≤ 300 ms from the request log;
  - D4: exactly one `onboarding.llm` line for the POST with `calls: 1` and its `costUsd`.
  The `onboarding` model is already openrouter deepseek/deepseek-v4-flash in the dev DB. Do not PUT settings
  unless it is needed, and then send the full map.
- **Security:** a `security-reviewer` pass on the final diff (prompt injection, path and command validation,
  clone containment, log contents, tenancy, markdown rendering).

## Risks & mitigations
- Facts gathering on a 5 000-file index exceeds 2 000 ms → the reads are single queries plus ≤ 200 directory
  probes. `factsMs` is in the log line; check it on the demo repo. If it is slow, lower the probe cap (no WHAT
  change).
- The cheap model ignores the cite-exactly rule (seen once with PC-AC17) → validation drops what does not match,
  and the skeleton parts stay deterministic. The demo may need a Regenerate. Dropped counts in the log show how
  much was dropped.
- W1 in-wave contract dependency (T3 on T1) → T1 is a one-file task, and T3's gotcha says how to wait. The main
  session verifies typechecks per wave.
- `getCriticalPaths` tie-break change → its only caller is this feature (`git grep getCriticalPaths`); the
  existing repo-intel tests run in T2's acceptance.
- Out of scope / Recommendations:
  - remove or rewrite `server/src/prompts/onboarding.system.md` (superseded);
  - promote `useCopyToClipboard` to `src/lib/` once a second route copies text;
  - `doc-writer` adds the two endpoints and the route to `server/README.md` and `client/README.md`;
  - a deterministic e2e flow for the tour empty state.

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged (none)
- [x] Every P1 AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it (7 tasks, 3 waves, ≤ 3 parallel)
- [x] Dependencies form a DAG: T1, T2, T3 → T4 (T1, T2), T5 (T1, T2), T6 (T1, T3) → T7 (T2, T4, T5)
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths (W1: contract files / server repo-intel + onboarding facts files / client tour + nav + data layer; W2: onboarding `domain/{prompt,input,answer,commands,validate,tour}` + `constants.ts` / `repository.ts`, `mapper.ts`, `ports.ts` / client tour folder + MermaidDiagram); the execution brief is present
- [x] Every Acceptance is measurable
- [x] Shared-contract changes are an explicit early task that mirrors the client copy (T1)

## Cross-model review

Date 2026-12-06. Reviewer: `openai/gpt-5.6-terra` through OpenRouter (OpenAI family; the planner is Claude Opus),
given the spec and this plan only. Verdict: approve with changes; 49.3 s, 29 041 prompt + 4 792 completion tokens,
$0.13. All findings accepted; the amendments are part of the named tasks' text.

| # | Sev. | Task / AC | Finding | Amendment |
|---|---|---|---|---|
| 1 | high | T4 / OG-AC9 | Copyable commands are built from repo-controlled script, Make-target and Compose-service names; blocking a few metacharacters does not make them shell-safe. | Accept a source identifier only if it matches `^[A-Za-z0-9][A-Za-z0-9._:/@-]*$` (package dirs: the same per path segment); anything else is never turned into a command. Adversarial tests: names with spaces, quotes, `*`, `?`, `&`, `(`, `\`, `#`. |
| 2 | high | T2 / OG-AC9, OG-AC13 | Package directories were limited to depth ≤ 2, so a nested package loses its manifest and run facts. | Candidate dirs at any depth from indexed paths (ancestors that hold a manifest), byte-sorted, at most 10 chosen by: root first, then dirs holding the most indexed files, ties by byte order. Test with a package at depth 3. |
| 3 | medium | T6 / OG-AC3 | First tasks showed a plain file list. | Each validated task file is a link to GitHub at `indexed_sha` (new tab, `rel="noopener noreferrer"`, accessible name); no link without an indexed SHA. Component test. |
| 4 | medium | T2 / OG-AC13 | `pyproject.toml` dependencies were not read. | Parse dependency names from `pyproject.toml` (`[project] dependencies` and `[tool.poetry.dependencies]`) with a small line-based reader; other formats are reported as "dependencies not read", never as empty. Python fixture test. |
| 5 | medium | T2 / OG-AC13 | Endpoints / crons inside one file had no defined order. | Sort endpoint and cron values by byte order within each file before the file-rank ordering and caps; the byte-identical input test shuffles them. |
| 6 | medium | T7 / OG-AC10, OG-AC15 | Invalid output was detected by matching the error message. | Classify by error type when the LLM adapter throws a typed structured-output error (check the OpenRouter/OpenAI adapters); message matching only as a logged fallback. Tests cover both classes without asserting provider wording. |
| 7 | medium | T4 | Skeleton run steps were grouped per directory. | Build them by category first (install → env → compose → dev/start), package dirs in byte order inside each category. Multi-package ordering test. |
| 8 | low | T1 | Section titles were unconstrained. | Refine `title` to the fixed English title for each `kind`. |

Spec ambiguity, resolved here: for a `model_not_configured` skeleton the status line names the provider resolved from
the current `onboarding` setting at read time; this is stated in the UI copy ("currently configured provider").
