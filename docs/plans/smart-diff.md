# Development Plan: Smart Diff (reviewer-ordered "Files changed" tab)

## Overview
The "Files changed" tab lists files in GitHub order, and agent findings are only visible on the "Agent runs"
tab. Smart Diff groups PR files by role (core → tests → wiring → docs → boilerplate) through a new
deterministic endpoint `GET /pulls/:id/smart-diff` (no LLM), and shows the latest review findings inside the
diff: a counter per group, a dot per file, and an inline finding card with a severity stripe under the cited
line. A "Smart order | Original order" toggle (default Smart) keeps the current GitHub-order view one click away.

Context read before planning: root, `server/`, `client/` CLAUDE.md + INSIGHTS.md, `onion-architecture`
(SKILL, examples, migration), `react-frontend-architecture` (SKILL, data-layer, devdigest-client), the
prototype screenshots hw1–hw4, and the upstream reference (inspiration only). Insights that apply are folded
into each task's **Known gotchas**.

## Requirements
- **R1** Pure `classifyFile(path): SmartDiffRole`. First match wins: boilerplate → tests → wiring → docs → core. Patterns and the display order live in ONE constants file. The function can be imported without a request.
- **R2** `SmartDiffRole` widened to `core | tests | wiring | docs | boilerplate` in both `brief.ts` copies, which stay byte-identical.
- **R3** `GET /pulls/:id/smart-diff` returns `SmartDiff`. Groups come in the fixed role order, `finding_lines` are built from `start_line` of the latest review per agent, and `split_suggestion` is minimal (`too_big:false`, `total_lines = Σ(additions+deletions)`, `proposed_splits:[]`). The response is validated by the contract schema. No LLM call. Onion layering: route → service → store port, `wiring.ts`.
- **R4** Smart view: one header per non-empty group with role label, short description and "N files". core/tests/wiring start expanded. docs/boilerplate start collapsed unless a file in the group has a finding. Files inside follow `AUTO_EXPAND_MAX_LINES`.
- **R5** Header row: "REVIEWER-ORDERED DIFF" eyebrow, "N files · +A −D", and on the right a Show/Hide findings button plus a "Smart order | Original order" segmented toggle. The default is Smart order.
- **R6** Findings in the diff:
  - The group counter is a red dot + the number of FILES with findings (2 findings in 1 file → 1), shown right before "N files".
  - The file card gets a dot next to the path (no number), separate from the GitHub comment counter.
  - The cited line gets a colored left stripe and a right-side label (CRITICAL→"blocker", WARNING→"warning", SUGGESTION→"suggestion"; colors and icons from `SEV`).
  - Under the line goes a finding card (severity, title, rationale, suggested fix, Accept/Dismiss) that collapses to one line.
  - Several findings on one line render as separate cards.
  - A finding whose line is not in the patch goes into a block at the end of the file.
- **R7** One toggle hides/shows inline finding cards AND GitHub comment threads (it extends the existing DiffTab comments toggle).
- **R8** Before any review has run, the header shows "Review not run yet" and there are no zero counters.
- **R9** Counters, dots and cards update after a run finishes without a reload (query refetch/invalidation), even while the Files changed tab is open.
- **R10** Original order = the files in GitHub order (`pr.files`), no group headers. Switching order is a pure client re-render: no API, RSC or LLM request. Smart-diff data is fetched once.
- **R11** Group headers are sticky while scrolling through their files.
- **R12** Every new UI string comes from `client/messages/en/prReview.json` → `smartDiff`.
- **R13** Tests: a classifier table test written first, including the three tricky cases; domain/service/route tests on the server; component tests on the client; a deterministic e2e flow.

## Affected modules & contracts
- **server**: new feature module `src/modules/smart-diff/`, registered in `src/modules/index.ts`. Its store only reads `pull_requests`, `pr_files`, `reviews`, `findings`. The `reviews` module is not touched.
- **client**:
  - shared `components/diff-viewer/` learns findings through a slot API.
  - New route components `InlineFindingCard`, `SmartDiffView`; `DiffTab` is rewritten; `page.tsx` gets small edits.
  - First query factory in `src/lib/queries/`.
  - i18n keys.
- **e2e**: one new read-only flow.
- **reviewer-core**: no code change. Typecheck only, because it compiles the server's shared contracts.
- **Contracts (explicit callout: edit to an EXISTING shared contract):** `server/src/vendor/shared/contracts/brief.ts`
  `SmartDiffRole` goes from `['core','wiring','boilerplate']` to `['core','tests','wiring','docs','boilerplate']`, mirrored to
  `client/src/vendor/shared/contracts/brief.ts`. The change is additive (widening). A grep shows no exhaustive consumer
  (`switch`/`Record<SmartDiffRole,…>`) in server, client or reviewer-core today. `SmartDiffResponse` (= `SmartDiff`) in
  `review-api.ts` is reused unchanged. No new contract files.

## Architecture changes
- **Own module instead of `reviews/smart-diff/`.**
  - `server/.dependency-cruiser.cjs` assigns rings only to files directly under `src/modules/<name>/` (`MOD = '^src/modules/[^/]+/'`). Files in `reviews/smart-diff/` would have no ring: R1–R3 would not be enforced, and a Drizzle store there would break R4.
  - `reviews/` is also a legacy module (its service takes `Container`).
  - `modules/index.ts` already lists "intent/smart-diff" as a future module.
  - Result: `src/modules/smart-diff/` with the canonical onion shape. It holds the repo's first `wiring.ts`.
- **Server rings** (all `server/src/modules/smart-diff/`):
  - Domain (R1):
    - `constants.ts`: `SMART_DIFF_ROLE_ORDER` (display order) + `CLASSIFICATION_RULES` (precedence-ordered `{ role, patterns: { glob, test: RegExp }[] }`; default `core`).
    - `helpers.ts`: `classifyFile`.
    - `domain.ts`: input types `SmartDiffSourceFile {path, additions, deletions}`, `FindingAnchor {file, start_line}`, `ReviewAnchors {agent_id, created_at, findings: FindingAnchor[]}`, plus `selectLatestReviewPerAgent()` and `buildSmartDiff()`.
  - Ports: `ports.ts`, `SmartDiffStore { getPrFiles(ws, prId): Promise<SmartDiffSourceFile[] | null>; listReviewAnchors(ws, prId): Promise<ReviewAnchors[]> }`. It imports the types from `domain.ts`.
  - Application: `service.ts`, `SmartDiffService({ store })` with `getForPull(ws, prId): Promise<SmartDiff>`. It throws `NotFoundError` when the PR is not in the workspace.
  - Infra: `repository.ts`, `DrizzleSmartDiffStore`. Rows never leave this file (R4); it returns port types.
  - Composition: `wiring.ts`, `createSmartDiffService(c: Container)`.
  - Driving: `routes.ts`, `GET /pulls/:id/smart-diff` with `schema: { params: IdParams, response: { 200: SmartDiffResponse } }` → `getContext` → one service call.
- **Latest-review rule (documented choice):**
  - Take the most recent review per agent: `kind='review'`, newest `created_at` per `agent_id`, with `null` agent_id treated as one bucket. Union the findings of those reviews.
  - Rejected: "only the single latest review" (hides 3 of 4 agents after "Run all"), and "all reviews" (re-runs duplicate findings).
  - Accepted and dismissed findings still count (same as the PR-list rollup, client INSIGHTS 2026-11-22) and render muted.
  - The same rule is implemented twice, on the server (`domain.ts`) and the client (`DiffTab/helpers.ts`), because the client cannot value-import `@devdigest/shared`. Both are pinned by the same test cases.
- **Empty groups (documented choice):** the server always returns all five groups in fixed order (stable contract shape, some with `files: []`). The client hides groups with 0 files, as the prototype hw1–hw4 does. A "0 files" header is noise, and the test PR has all five roles, so five headers show.
- **Client data flow (one source for the UI):**
  - Grouping comes from `useGetSmartDiff(prId)`, a new `queryOptions` factory.
  - Patches come from `pr.files` (already loaded by the page).
  - Dots, counters, stripes and cards all come from ONE source: `usePrReviews(prId)` → `selectLatestFindings`. They can never disagree, and the existing reviews invalidations (run done, accept/dismiss, delete) refresh them.
  - The server's `finding_lines` implement the same rule. They serve the contract and non-UI consumers (the later prompt filter) and are not read by the UI.
  - The client derives groups by walking `pr.files` (GitHub order) and looking up each path's role in the smart-diff response. A path missing from a stale response falls back to `core`, the classifier's default bucket.
- **Shared diff-viewer stays route-agnostic (STR-1):**
  - New `DiffFindingApi { findings: FindingRecord[]; showFindings: boolean; renderFinding(f): ReactNode }` in `components/diff-viewer/findings.ts`. It mirrors the existing `DiffCommentApi` pattern.
  - The viewer owns anchoring (`RIGHT:${start_line}`, same key space as `keysForLine`), the stripe, the label, the file dot and the trailing "outside this diff" block.
  - The route passes `renderFinding = f => <InlineFindingCard finding={f} prId={prId} />`, because shared code may not import from `src/app`.
- **View state:** `order` and the annotations toggle are `useState` in `DiffTab`, not URL params. This is a deliberate DATA-4 exception: `router.replace` would trigger an RSC round trip, and R10 forbids any network call on toggle.
  - The annotations toggle uses an override pattern, `showAnnotations = override ?? findings.length > 0`. Findings are visible by default; a PR with only GitHub comments keeps today's "hidden by default".
  - Group open state uses overrides as well, `open = override[role] ?? defaultOpen(role, hasFindings)`. A docs group opens by itself when findings arrive, until the user toggles it.
- **Run-settled refresh (R9):** `page.tsx` watches `reviewRunning`, which comes from the page-level, server-polled `usePrActiveRuns`. On a true→false edge it calls `refetchReviews()` and invalidates `smartDiffQueries.detail(prId).queryKey`. Today only `FindingsTab`'s `RunStatus.onDone` refetches, and that does not happen while the diff tab is shown.

```mermaid
flowchart LR
  T1[T1 contract] --> T2[T2 classifier] --> T3[T3 domain build] --> T4[T4 ports+service] --> T5[T5 store+route]
  T1 --> T6[T6 i18n] --> T8[T8 diff-viewer findings] --> T10[T10 SmartDiffView]
  T1 --> T7[T7 query+hook]
  T6 --> T9[T9 InlineFindingCard]
  T7 --> T11[T11 DiffTab]
  T9 --> T11
  T10 --> T11 --> T12[T12 page.tsx] --> T13[T13 e2e flow] --> T14[T14 verify + insights]
  T5 --> T13
```
One implementer runs the tasks in numeric order T1→T14 (contract → classifier+tests → route → client). The DAG
also allows a server track (T2–T5) and a client track (T6–T12) to run in parallel after T1, because their owned paths are disjoint.

## Phased tasks

### Phase 1 — Contract
- **T1**
  - **Action:**
    - In `SmartDiffRole` write `z.enum(['core','tests','wiring','docs','boilerplate'])`, with the members in display order.
    - Copy the file byte-for-byte to the client copy.
    - In `server/test/contracts.test.ts`, extend the `SmartDiff (data.jsx DIFF)` case:
      - a payload with all five roles parses;
      - `SmartDiffRole.options` equals the five roles in that order;
      - `role: 'generated'` is rejected.
  - **Module:** server (+ client mirror)
  - **Type:** backend
  - **Skills to use:** zod, typescript-expert, `/sync-shared` (diff step only)
  - **Owned paths:** `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/test/contracts.test.ts`
  - **Depends-on:** none
  - **Risk:** low
  - **Known gotchas:**
    - The two shared copies are identical today (`diff -r` is empty). Edit the server copy first, then copy only `brief.ts`; nothing else needs syncing.
    - If reviewer-core typecheck fails on missing modules, run `npm ci` in `reviewer-core` first (server/CLAUDE.md).
  - **Acceptance:**
    - `diff -r server/src/vendor/shared client/src/vendor/shared` prints nothing.
    - `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts` passes.
    - `cd client && pnpm typecheck` passes.
    - `cd reviewer-core && npm run typecheck` passes.

### Phase 2 — Server domain (pure, R1)
- **T2**
  - **Action:** TDD.
    - FIRST write `server/test/smart-diff-classify.test.ts`: an `it.each` table over `classifyFile`. Run it and see it fail.
    - Then add `constants.ts`:
      - `SMART_DIFF_ROLE_ORDER = ['core','tests','wiring','docs','boilerplate'] as const satisfies readonly SmartDiffRole[]`
      - `CLASSIFICATION_RULES` in precedence order boilerplate → tests → wiring → docs
      - `DEFAULT_ROLE = 'core'`
      - each pattern stored as `{ glob, test }`; the glob string documents the RegExp
    - Then add `helpers.ts` → `classifyFile(path)`.
    - Matching semantics, documented in the constants header:
      - a pattern without `/` matches the basename at any depth;
      - a pattern with a leading dir and no `**/` is anchored at the repo root (`dist/**`, `build/**`, `e2e/**`, `docs/**`, `.github/**`, `.claude/**`);
      - `**/x/**` matches a whole path segment at any depth, including the root;
      - matching is case-sensitive.
    - Patterns per role:
      - boilerplate: `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/**`, `build/**`, `**/__snapshots__/**`, `*.snap`, `*.generated.*`, `*.min.js`
      - tests: `*.test.ts`, `*.test.tsx`, `*.it.test.ts`, `*.spec.ts`, `**/test/**`, `**/tests/**`, `**/__tests__/**`, `e2e/**`
      - wiring: basename `index.ts`/`index.js`, `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`, `docker-compose*.yml`, `.github/**`, `.claude/**`
      - docs: `*.md`, `docs/**`, `README*`, `CHANGELOG*`, `LICENSE`
      - core: everything else
    - Required table rows (path → role):
      - **tricky, must be present:**
        - `__tests__/__snapshots__/x.snap`→boilerplate
        - `.claude/skills/security/SKILL.md`→wiring
        - `e2e/README.md`→tests (pinned decision: `e2e/**` precedes docs)
      - boilerplate: `pnpm-lock.yaml`, `client/pnpm-lock.yaml`, `package-lock.json`, `e2e/package-lock.json` (boilerplate beats tests), `yarn.lock`, `Cargo.lock`, `dist/index.js`, `build/app.js`, `src/__snapshots__/Button.test.tsx.snap`, `src/api.generated.ts`, `public/vendor.min.js`
      - tests: `src/a.test.ts`, `src/A.test.tsx`, `server/test/reviews.it.test.ts`, `src/a.spec.ts`, `test/helpers/pg.ts`, `packages/x/tests/util.ts`, `src/__tests__/a.ts`, `src/test/index.ts` (tests beat the wiring barrel), `e2e/specs/05-pr-diff.flow.json`
      - wiring: `src/index.ts`, `lib/index.js`, `vite.config.ts`, `client/next.config.mjs`, `tsconfig.json`, `server/tsconfig.build.json`, `.eslintrc.json`, `.env`, `.env.example`, `docker-compose.yml`, `docker-compose.dev.yml`, `.github/workflows/ci.yml`, `.github/PULL_REQUEST_TEMPLATE.md` (wiring beats docs), `.claude/settings.json`
      - docs: `README.md`, `server/README.md`, `README`, `docs/adr/0001-onion.md`, `docs/diagram.png`, `CHANGELOG`, `CHANGELOG.md`, `LICENSE`, `src/notes.md`
      - core: `src/middleware/ratelimit.ts`, `server/src/modules/reviews/service.ts`, `src/build/plan.ts` (root-anchored `build/`), `src/index.tsx` (barrel rule is .ts/.js only), `package.json` (not in any list → core, per spec), `src/contest.ts`, `src/testing/helpers.ts` (segment ≠ `test`), `src/distance.ts`
    - Extra test: the set of `SMART_DIFF_ROLE_ORDER` equals the set of `SmartDiffRole.options`. This catches an enum change that is missing from the order.
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture (R1), typescript-expert, zod
  - **Owned paths:** `server/test/smart-diff-classify.test.ts`, `server/src/modules/smart-diff/constants.ts`, `server/src/modules/smart-diff/helpers.ts`
  - **Depends-on:** T1
  - **Risk:** low
  - **Known gotchas:**
    - R1: these files may import only `@devdigest/shared` (type) and each other. No `db/*`, `platform/container`, Fastify or I/O.
    - Server tests live flat in `server/test/`.
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/smart-diff-classify.test.ts` is green, with all rows above present.
    - `grep -c "SMART_DIFF_ROLE_ORDER\|CLASSIFICATION_RULES" server/src/modules/smart-diff/constants.ts` ≥ 2.
    - No pattern literal appears outside `constants.ts`: `grep -rn "__snapshots__" server/src/modules/smart-diff` hits only `constants.ts`.
- **T3**
  - **Action:** Add `domain.ts` with the input types (listed under Architecture changes) and two functions.
    - `selectLatestReviewPerAgent(reviews: ReviewAnchors[]): ReviewAnchors[]`:
      - sort a copy by `created_at` desc; do not trust input order;
      - keep the first review per `agent_id ?? null` bucket.
    - `buildSmartDiff(files: SmartDiffSourceFile[], anchors: FindingAnchor[]): SmartDiff`:
      - classify each file and build all 5 groups in `SMART_DIFF_ROLE_ORDER`;
      - keep input order inside a group;
      - `finding_lines` = sorted unique `start_line` of anchors whose `file === path`;
      - anchors for files that are not in the PR are ignored;
      - `pseudocode_summary: null`;
      - `split_suggestion = { too_big: false, total_lines: Σ(additions+deletions), proposed_splits: [] }`.
    - Test file `server/test/smart-diff-build.test.ts`:
      - "returns all five groups in core→tests→wiring→docs→boilerplate order, empty ones with files: []"
      - "keeps GitHub order inside a group"
      - "finding_lines are sorted and de-duplicated ([12,3,12] → [3,12])"
      - "ignores anchors for files not in the PR"
      - "split_suggestion is minimal and total_lines sums additions+deletions"
      - "output passes SmartDiff.parse"
      - "latest per agent: an older review of the same agent is dropped, other agents kept"
      - "null agent_id is one bucket"
      - "result does not depend on input order"
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture (R1, R11), typescript-expert, zod
  - **Owned paths:** `server/src/modules/smart-diff/domain.ts`, `server/test/smart-diff-build.test.ts`
  - **Depends-on:** T2
  - **Risk:** low
  - **Known gotchas:**
    - Keep the domain types in `domain.ts` (ports import them, not the other way round).
    - Use `SmartDiff` from `@devdigest/shared` as the return type.
  - **Acceptance:** `cd server && pnpm exec vitest run test/smart-diff-build.test.ts` is green, with all 9 named cases.

### Phase 3 — Server application, infrastructure, route (R3)
- **T4**
  - **Action:**
    - `ports.ts`: `SmartDiffStore` (signatures under Architecture changes; every method is tenant-scoped by `workspaceId`).
    - `service.ts`: `SmartDiffService` with `constructor(private readonly deps: { store: SmartDiffStore })`, and `getForPull(ws, prId)`:
      - `files = await store.getPrFiles(ws, prId)`; if `null`, throw `NotFoundError('Pull request not found')`;
      - `reviews = await store.listReviewAnchors(ws, prId)`;
      - return `buildSmartDiff(files, selectLatestReviewPerAgent(reviews).flatMap(r => r.findings))`.
    - Test `server/test/smart-diff-service.test.ts` with an in-memory `SmartDiffStore`:
      - "throws NotFoundError when the PR is not in the workspace"
      - "groups files before any review exists (all finding_lines empty)"
      - "finding_lines come from the latest review per agent only"
      - "passes the workspaceId to every store call"
      - "result passes SmartDiffResponse.parse"
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture (R3, R6, R11), typescript-expert
  - **Owned paths:** `server/src/modules/smart-diff/ports.ts`, `server/src/modules/smart-diff/service.ts`, `server/test/smart-diff-service.test.ts`
  - **Depends-on:** T3
  - **Risk:** low
  - **Known gotchas:**
    - R3: no `Container`, no Drizzle, no concrete store in `service.ts`.
    - Errors come from `platform/errors.ts`.
    - The deps have no LLM/GitHub port at all, which is what guarantees "no model call".
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/smart-diff-service.test.ts` is green.
    - `grep -rniE "llm|completeStructured|github" server/src/modules/smart-diff` returns nothing.
- **T5**
  - **Action:**
    - `repository.ts`: `DrizzleSmartDiffStore implements SmartDiffStore`.
      - `getPrFiles`: select the PR by `(workspaceId, id)`; return `null` if it is missing; otherwise return `pr_files` rows mapped to `{path, additions, deletions}`.
      - `listReviewAnchors`: reviews with `workspaceId`, `prId` and `kind='review'`, ordered by `createdAt desc`, plus one `inArray` query for their findings `{reviewId, file, startLine}`. Map to `ReviewAnchors` with an ISO `created_at`.
    - `wiring.ts`: `createSmartDiffService(c) → new SmartDiffService({ store: new DrizzleSmartDiffStore(c.db) })`.
    - `routes.ts`:
      - default plugin with `withTypeProvider<ZodTypeProvider>()`;
      - `app.get('/pulls/:id/smart-diff', { schema: { params: IdParams, response: { 200: SmartDiffResponse } } }, …)` → `getContext` → `service.getForPull(workspaceId, req.params.id)`.
    - Register `smartDiff` in `server/src/modules/index.ts`.
    - Add `/pulls/:id/smart-diff` to the API-map mermaid in `server/README.md`.
    - Tests:
      - (a) no-DB `server/test/smart-diff-route.test.ts`: "GET /pulls/not-a-uuid/smart-diff → 422 validation_error". This proves the route is registered; an unregistered route would give 404.
      - (b) `server/test/smart-diff.it.test.ts`, using `test/helpers/pg.ts`, `seed()`, and its own PR rows. Files cover all five roles in a mixed GitHub order, including `package-lock.json`. There are two reviews from agent A (old one on line 5, new one on line 12) and one from agent B.
        - "200 + body passes SmartDiffResponse.parse"
        - "groups in fixed order, package-lock.json in boilerplate"
        - "finding_lines = [12] for agent A's file (older review ignored) and include agent B's lines"
        - "unknown PR uuid → 404"
  - **Module:** server
  - **Type:** backend
  - **Skills to use:** onion-architecture (R2, R4, R8), fastify-best-practices, drizzle-orm-patterns, zod, security
  - **Owned paths:** `server/src/modules/smart-diff/repository.ts`, `server/src/modules/smart-diff/wiring.ts`, `server/src/modules/smart-diff/routes.ts`, `server/src/modules/index.ts`, `server/test/smart-diff-route.test.ts`, `server/test/smart-diff.it.test.ts`, `server/README.md`
  - **Depends-on:** T4
  - **Risk:** medium
  - **Known gotchas:**
    - A test that imports `test/helpers/pg.ts` MUST be named `*.it.test.ts` (server/CLAUDE.md). It is skipped without Docker.
    - `getContext` needs the seeded user + workspace (call `seed()`).
    - `response` schema + `serializerCompiler` means a contract mismatch becomes `500 internal_error` (`server/src/app.ts:144`). Treat such a 500 in tests as a contract bug, not flakiness.
    - The registry is static: add one import plus one entry; autoload stays unused.
    - `pr_files` has no order column (uuid PK). The client re-derives GitHub order from `pr.files`, so do not add an ORDER BY to fake it.
    - Root INSIGHTS (2026-11-29): in a worktree with a symlinked `server/node_modules`, `pnpm arch:check --ignore-known` reports legacy npm edges (e.g. `pulls/routes.ts → drizzle-orm`) as new. The module-scoped command below has no baseline dependence, so judge by that.
  - **Acceptance:**
    - `cd server && pnpm -s exec depcruise src/modules/smart-diff --config .dependency-cruiser.cjs --no-ignore-known --output-type err-long` reports 0 errors.
    - `pnpm arch:check` shows no violation whose `from` is under `src/modules/smart-diff/`.
    - `pnpm typecheck` passes.
    - `pnpm exec vitest run --exclude '**/*.it.test.ts'` is green.
    - With Docker: `pnpm exec vitest run smart-diff.it.test` is green.
    - Live check: `curl -s localhost:3001/pulls/<seeded PR uuid>/smart-diff` returns 5 groups.

### Phase 4 — Client foundations
- **T6**
  - **Action:** In `client/messages/en/prReview.json` → `smartDiff`, keep the existing keys and change `filesCount` to `"{count, plural, one {# file} other {# files}}"`. Add these keys:
    - role labels: `testsLabel` "Tests", `docsLabel` "Docs"
    - descriptions: `coreDescription` "The substance of the change — review closely", `testsDescription` "Checks that the change works", `wiringDescription` "Hooks the core into the app", `docsDescription` "Explains the change — read for context", `boilerplateDescription` "Generated / mechanical — skim"
    - header: `eyebrow` "Reviewer-ordered diff", `summary` "{files, plural, one {# file} other {# files}} · +{additions} −{deletions}"
    - order toggle: `orderLabel` "Diff order", `smartOrder` "Smart order", `originalOrder` "Original order"
    - annotations toggle: `hideFindings`/`showFindings`, `hideComments`/`showComments`, `hideAnnotations` "Hide comments & findings", `showAnnotations` "Show comments & findings"
    - findings state:
      - `reviewNotRun` "Review not run yet — run a review to see its findings here"
      - `filesWithFindings` "{count, plural, one {# file has findings} other {# files have findings}}"
      - `fileHasFindings` "has review findings"
      - `findingsOutsideDiff` "{count, plural, one {# finding} other {# findings}} on lines outside this diff"
    - line labels: `lineLabel.CRITICAL` "blocker", `lineLabel.WARNING` "warning", `lineLabel.SUGGESTION` "suggestion"
    - finding card: `findingLine` "line {lines}", `expandFinding`, `collapseFinding`
    - errors: `loadError` "Couldn't load the reviewer-ordered diff."
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (UI text), next-best-practices
  - **Owned paths:** `client/messages/en/prReview.json`
  - **Depends-on:** T1
  - **Risk:** low
  - **Known gotchas:**
    - No hard-coded UI text (client/CLAUDE.md).
    - `smartDiff.*` keys are unused anywhere today (grep), so changing `filesCount` is safe.
    - The test utils load every namespace through `import.meta.glob`.
  - **Acceptance:**
    - `node -e "JSON.parse(require('fs').readFileSync('client/messages/en/prReview.json','utf8'))"` exits 0.
    - Every key above exists, checked by `node -e` printing `Object.keys(require('./client/messages/en/prReview.json').smartDiff)`.
- **T7**
  - **Action:**
    - Create `client/src/lib/queries/smartDiffQueries.ts`. No `'use client'`; type-only import of `SmartDiffResponse`.
      - `smartDiffQueries = { all: () => ['smart-diff'] as const, details: () => [...all(), 'detail'] as const, detail: (prId: string) => queryOptions({ queryKey: [...details(), prId] as const, queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`) }) }`
    - Create `client/src/lib/hooks/useGetSmartDiff.ts`: `export const useGetSmartDiff = (prId: string) => useQuery(smartDiffQueries.detail(prId))`.
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (DATA-1..3, NXT-1, CNS-1)
  - **Owned paths:** `client/src/lib/queries/smartDiffQueries.ts`, `client/src/lib/hooks/useGetSmartDiff.ts`
  - **Depends-on:** T1
  - **Risk:** low
  - **Known gotchas:**
    - This is the first factory in the repo, so create the folder.
    - Do NOT add the hook to the legacy `lib/hooks/index.ts` barrel (STR-3). Import the file itself.
    - Use `import type` from `@devdigest/shared`; a value import breaks `next dev`.
    - The hook is called from `DiffTab`, which is always mounted while the tab shows. Toggling order never remounts the consumer, so the default `staleTime` is enough and no `enabled` flag is needed (DiffTab only renders once `prId` and `pr` exist).
  - **Acceptance:**
    - `cd client && pnpm typecheck` passes.
    - `grep -rn "\"use client\"" client/src/lib/queries` returns nothing.
- **T8**
  - **Action:** Teach the shared diff-viewer about findings.
    - (a) `components/diff-viewer/findings.ts`:
      - `DiffFindingApi` (Architecture changes);
      - `findingLineKey(f) = lineKey('RIGHT', f.start_line)`;
      - `partitionFindings(fileFindings, renderedKeys) → { matched: Map<key, FindingRecord[]>; outside: FindingRecord[] }`. Match only RIGHT keys, so a line present only as a deleted (LEFT) line does not match. Each matched list is sorted by severity rank, then confidence desc;
      - `worstSeverity(findings)`.
    - (b) `constants.ts`: `SEVERITY_RANK satisfies Record<Severity, number>` (CRITICAL > WARNING > SUGGESTION).
    - (c) `FileCard`:
      - new optional prop `findings?: DiffFindingApi`; narrow by `file.path` in a memo;
      - a red dot right after the path when the file has ≥1 finding: `aria-hidden` dot + `.dd-sr-only` text `t('smartDiff.fileHasFindings')`, placed separately from the MessageSquare comment counter;
      - pass matched findings per line to `CodeLine`;
      - render `FindingsOutsideDiff` at the end of the body. It covers lines not in the patch and the `patch: null` case.
    - (d) `CodeLine`, new props `findings: FindingRecord[]`, `findingApi?: DiffFindingApi`:
      - when `findings.length > 0`, the row gets an inset left stripe (`boxShadow: inset 3px 0 0 SEV[worst].c`; no border, so no layout shift) and a right-aligned label (SEV icon + `t('smartDiff.lineLabel.<worst>')`, color `SEV[worst].c`). The stripe and label stay visible when cards are hidden;
      - when `findingApi.showFindings`, render each finding as `<div style={cs.thread}>{renderFinding(f)}</div>` under the line, before the GitHub threads.
    - (e) New `components/diff-viewer/FindingsOutsideDiff.tsx`: title `t('smartDiff.findingsOutsideDiff', {count})` + cards through `renderFinding`. Render nothing when the list is empty or `showFindings` is false.
    - (f) `DiffViewer`: new optional `findings?: DiffFindingApi` passed through.
    - (g) `styles.ts`: `findingStripeFor(sev)`, `s.findingLabel`, `s.findingDot`.
    - Tests:
      - `components/diff-viewer/findings.test.ts`:
        - "anchors a finding to RIGHT:start_line"
        - "a line outside the patch goes to outside"
        - "a deleted-only line does not anchor"
        - "two findings on one line both match, CRITICAL first"
        - "worstSeverity"
      - extend `DiffViewer/DiffViewer.test.tsx` with `describe('DiffViewer — findings')`:
        - "renders the finding card right under its line, with a stripe and the 'blocker' label"
        - "several findings on one line render as separate cards"
        - "file header shows a findings dot (sr-only text) separate from the comment counter"
        - "a finding outside the patch is listed at the end of the file"
        - "showFindings=false hides the cards but keeps the dot and the line label"
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (STR-1, CMP-2/3, CNS-1), react-best-practices, react-testing-library, typescript-expert
  - **Owned paths:** `client/src/components/diff-viewer/findings.ts`, `client/src/components/diff-viewer/findings.test.ts`, `client/src/components/diff-viewer/constants.ts`, `client/src/components/diff-viewer/FindingsOutsideDiff.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `client/src/components/diff-viewer/CodeLine/CodeLine.tsx`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`, `client/src/components/diff-viewer/styles.ts`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.test.tsx`
  - **Depends-on:** T6
  - **Risk:** medium
  - **Known gotchas:**
    - Shared code must not import from `src/app` (STR-1), hence the `renderFinding` slot.
    - New files get no `index.ts` (legacy barrels stay as they are).
    - Keep the existing keys (`FileCard` keyed by path, `lineKeyOf` per line): drafts and open state depend on them.
    - Existing tests find the header with `name: /src\/a\.ts/`; the sr-only text keeps that regex matching.
    - Don't add `role="status"`: the toast region owns it, and `getByRole('status')` tests break (client INSIGHTS).
    - Leave the pre-existing hard-coded `"Add a comment on this line"` alone; it is out of scope.
    - Severity colors and icons come only from `SEV`. The words come from i18n (`SEV.label` says "Critical", but the spec wants "blocker").
  - **Acceptance:**
    - `cd client && pnpm test -- src/components/diff-viewer` is green, with the 10 named cases.
    - `pnpm typecheck && pnpm lint` pass.
- **T9**
  - **Action:** New route component `InlineFindingCard`, a simpler copy of `FindingCard` built for the diff. Props `{ finding: FindingRecord; prId: string }`.
    - Expanded by default. The header is a full-width `<button aria-expanded aria-controls aria-label=expand/collapse>` with: `SeverityBadge` (full label) + title (ellipsis) + accepted/dismissed tag + chevron.
    - Collapsed = exactly that one header line.
    - Expanded body:
      - meta: `t('smartDiff.findingLine', { lines: lineLabel(f) })` + `CategoryTag` + `ConfidenceNum`;
      - rationale via `Markdown`;
      - "Suggested fix" box when `suggestion` is set (`t('finding.suggestedFix')`);
      - Accept/Dismiss `Button`s (`t('finding.accept'|'finding.dismiss')`, `active` from `accepted_at`/`dismissed_at`, `disabled` while pending).
    - Actions go through the existing `useFindingAction()` (`action.mutate({ findingId: f.id, action, prId })`). Its `onSuccess` invalidates `['reviews', prId]`, so the card re-renders with the new state.
    - Left border color = `SEV[severity].c`. A muted look (opacity 0.6, line-through title) when accepted or dismissed, like `FindingCard`.
    - Test `InlineFindingCard.test.tsx`, with `fetch` mocked via `vi.stubGlobal`:
      - "shows severity, title, rationale and suggested fix when expanded (default)"
      - "collapses to a single header line and expands again"
      - "Accept posts /findings/:id/accept and refetches /pulls/:id/reviews"
      - "Dismiss posts /findings/:id/dismiss"
      - "renders the accepted / dismissed state from the record"
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (CMP-1/2/3, DATA-1), react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/InlineFindingCard/InlineFindingCard.tsx`, `…/InlineFindingCard/styles.ts`, `…/InlineFindingCard/InlineFindingCard.test.tsx`
  - **Depends-on:** T6
  - **Risk:** low
  - **Known gotchas:**
    - Reuse `lineLabel` from `../FindingCard/helpers` (same route; do not move it inside this feature).
    - Use per-side border longhands (`borderTopColor`…), never the `borderColor` shorthand next to `borderLeftColor`, or React warns and the stripe turns grey (client INSIGHTS 2026-11-29).
    - Don't use `.dd-stretch` here: the header is a plain button, so there are no nested interactive elements.
    - Keyboard tests must run on real timers (client INSIGHTS: user-event hangs under fake timers).
  - **Acceptance:**
    - `cd client && pnpm test -- InlineFindingCard` is green, with the 5 named cases.
    - `pnpm lint` passes.

### Phase 5 — Client composition
- **T10**
  - **Action:** New route component `SmartDiffView`. Props `{ files: PrFile[]; smartDiff: SmartDiff; findings: FindingRecord[]; reviewRun: boolean | undefined; commenting: DiffCommentApi; findingApi: DiffFindingApi }`.
    - `constants.ts`: `ROLE_META satisfies Record<SmartDiffRole, { labelKey; descriptionKey; color; collapsedByDefault: boolean }>`.
      - colors: core `var(--accent)`, tests `var(--ok)`, wiring `var(--warn)`, docs `var(--info)`, boilerplate `var(--text-muted)`
      - `collapsedByDefault` is true for docs and boilerplate only
    - `helpers.ts`:
      - `buildSmartGroups(prFiles, smartDiff)`: server group order; `pr.files` order inside a group; unknown path → core; groups with 0 files dropped; smart-diff paths not in `pr.files` ignored.
      - `countFilesWithFindings(groupFiles, findings)`: distinct `finding.file` among the group's paths.
      - `isGroupOpenByDefault(role, hasFindings) = !ROLE_META[role].collapsedByDefault || hasFindings`.
    - `SmartDiffGroup.tsx`, a private sub-component:
      - wrapper `<section>`;
      - sticky header `<button aria-expanded aria-controls>` (`position: sticky; top: 0; zIndex: 3; background: var(--bg-primary)`) with: chevron, color square, label, description, then on the right, when `reviewRun && count > 0`, a red dot + count + `.dd-sr-only` `filesWithFindings`, then `filesCount`;
      - the body (only when open) is `<DiffViewer files={group.files} commenting findings={findingApi} />`.
    - `SmartDiffView.tsx` keeps `overrides: Partial<Record<SmartDiffRole, boolean>>` and computes `open = overrides[role] ?? isGroupOpenByDefault(role, count > 0)`.
    - Tests:
      - `helpers.test.ts`:
        - buildSmartGroups (order, fallback, dropping)
        - "2 findings in one file count as 1"
        - "2 files with 5 findings count as 2"
        - the isGroupOpenByDefault matrix
      - `SmartDiffView.test.tsx`:
        - "renders non-empty groups in core→tests→wiring→docs→boilerplate order with label, description and file count"
        - "hides groups with no files"
        - "docs and boilerplate start collapsed, the others expanded"
        - "a docs group with a finding starts expanded"
        - "the group counter shows files-with-findings"
        - "no counters or dots when reviewRun is false"
        - "the group header is sticky" (`toHaveStyle({ position: 'sticky' })`)
        - "clicking a group header collapses it"
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (CMP-1/2/3, CNS-1, STR-2), react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/SmartDiffView/SmartDiffView.tsx`, `…/SmartDiffView/SmartDiffGroup.tsx`, `…/SmartDiffView/constants.ts`, `…/SmartDiffView/helpers.ts`, `…/SmartDiffView/helpers.test.ts`, `…/SmartDiffView/styles.ts`, `…/SmartDiffView/SmartDiffView.test.tsx`
  - **Depends-on:** T8
  - **Risk:** medium
  - **Known gotchas:**
    - `main` (AppFrame) is the scroll container, so sticky works only if no ancestor between the group and `main` sets `overflow: hidden`.
    - Put the sticky header INSIDE its `<section>`, so the next group pushes it off.
    - The z-index must beat CodeLine's "+" button (`zIndex: 1`) and `.dd-stretch` overlays (1/2).
    - A collapsed group unmounts its FileCards, which avoids parsing big lockfile patches.
    - Type-only imports from `@devdigest/shared`.
  - **Acceptance:**
    - `cd client && pnpm test -- SmartDiffView` is green, with all named cases.
    - `pnpm typecheck && pnpm lint` pass.
- **T11**
  - **Action:** Rewrite `DiffTab`. New props `{ prId: string; filesCount; additions; deletions; files; canComment }`.
    - Data hooks: `usePrComments`, `useCreatePrComment`, `usePrReviews(prId)`, `useGetSmartDiff(prId)`.
    - `helpers.ts`:
      - `selectLatestFindings(reviews)`: `kind==='review'`, newest `created_at` per `agent_id ?? null`, flatMap findings. Use the same cases as the server T3 test.
      - `hasReviewRun(reviews)`.
    - `constants.ts`: `DIFF_ORDERS = ['smart','original'] as const` + the `DiffOrder` type.
    - State:
      - `order` = `useState<DiffOrder>('smart')`;
      - `annotationsOverride` = `useState<boolean|null>(null)`, with `showAnnotations = override ?? findings.length > 0`.
      - Posting a comment sets the override to true (keeps today's behavior).
    - `commenting.showComments = showAnnotations`. `findingApi = { findings, showFindings: showAnnotations, renderFinding: f => <InlineFindingCard finding={f} prId={prId} /> }`.
    - Header row:
      - `SectionLabel icon="Code"` with `t('smartDiff.eyebrow')`;
      - next line `t('smartDiff.summary', {files: filesCount, additions, deletions})`;
      - `t('smartDiff.reviewNotRun')` when `reviews` loaded && `!hasReviewRun`;
      - on the right, the annotations `Button`, shown when findings>0 or comments>0. Its label picks findings/comments/annotations × hide/show;
      - on the right, `OrderToggle`: `<fieldset aria-label={t('smartDiff.orderLabel')}>` with two `aria-pressed` buttons.
    - Body:
      - smart: `Skeleton` while loading; an inline `ErrorState` (`t('smartDiff.loadError')`, `onRetry=refetch`) on error; otherwise `SmartDiffView`;
      - original: `<DiffViewer files={files} commenting findings={findingApi} />`;
      - zero files: the DiffViewer empty state in both modes.
    - Replace the hard-coded "Files changed · N files" / "Hide comments" strings.
    - Tests:
      - `DiffTab/helpers.test.ts`: the selectLatestFindings cases (older same-agent review dropped; summary kind ignored; null-agent bucket; order-independent) + hasReviewRun.
      - `DiffTab.test.tsx`, `fetch` mocked per URL:
        - "defaults to Smart order with the eyebrow and 'N files · +A −D'"
        - "Original order lists files in GitHub order without group headers; Smart order restores the groups"
        - "switching order twice fetches /smart-diff exactly once"
        - "Hide findings hides inline finding cards and GitHub comment threads; Show restores both"
        - "shows 'Review not run yet' and no counters when the PR has no review"
        - "counters and dots appear after the reviews query is invalidated, without remount"
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-frontend-architecture (DATA-1..4, CMP-1/2/3, NXT-1), react-best-practices, react-testing-library, next-best-practices
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`, `…/DiffTab/OrderToggle.tsx`, `…/DiffTab/constants.ts`, `…/DiffTab/helpers.ts`, `…/DiffTab/helpers.test.ts`, `…/DiffTab/styles.ts`, `…/DiffTab/DiffTab.test.tsx`
  - **Depends-on:** T7, T9, T10
  - **Risk:** medium
  - **Known gotchas:**
    - Use `<fieldset>`, not `role="group"` (Biome `useSemanticElements`, client INSIGHTS). Reset its border/margin/padding/minWidth.
    - Don't add `role="status"` (toast region conflict).
    - The legacy `DiffTab/index.ts` stays; `page.tsx` imports it.
    - `usePrReviews` shares the `['reviews', prId]` cache with the page, so there is no extra request.
    - e2e flow 05 expects `src/config.ts` visible on the default tab. Seeded PR #482 files are all core, so Smart order shows them expanded. Keep it that way.
  - **Acceptance:**
    - `cd client && pnpm test -- DiffTab` is green, with all named cases.
    - `pnpm typecheck && pnpm lint` pass.
- **T12**
  - **Action:** In `page.tsx`:
    - pass `additions={pr.additions} deletions={pr.deletions}` to `DiffTab`; `prId` is already narrowed to `string` after the `prId == null` early return;
    - add the run-settled refresh. A `useRef` edge detector on `reviewRunning`, using the `React.useEffectEvent` pattern from `RunStatus.tsx:22-34`, calls `refetchReviews()` and `qc.invalidateQueries({ queryKey: smartDiffQueries.detail(prId).queryKey })` on true→false. Guard against `prId === null`.
  - **Module:** client
  - **Type:** ui
  - **Skills to use:** react-best-practices (effects), react-frontend-architecture (DATA-2)
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`
  - **Depends-on:** T7, T11
  - **Risk:** low
  - **Known gotchas:**
    - All hooks must sit BEFORE the first conditional `return` (`repoNotFound`).
    - Use `refetchReviews()` instead of a hand-typed `['reviews', prId]` key (DATA-2).
    - The review rows are persisted before the agent_run leaves `running` (`run-executor.ts` 218–243), so the refetch on the edge sees the new findings.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm test && pnpm lint` pass.
    - Manual: with Files changed open, start a run from the header, switch back to Files changed while it runs. Within 5 s of completion (the activeRuns poll is 4 s), the group counters and file dots appear without a reload.

### Phase 6 — Regression flow, verification, insights
- **T13**
  - **Action:** Add `e2e/specs/08-pr-smart-diff.flow.json`:
    - open the app → PR #482 → `find role button click --name "Files changed"`;
    - `wait --text "Smart order"`, then `wait --text "src/config.ts"` (core group expanded by default);
    - `find role button click --name "Original order"`, then `wait --text "src/config.ts"`.
    - Read-only seeded data, no LLM.
  - **Module:** e2e
  - **Type:** e2e
  - **Skills to use:** none beyond the e2e CLAUDE.md rules
  - **Owned paths:** `e2e/specs/08-pr-smart-diff.flow.json`
  - **Depends-on:** T5, T12
  - **Risk:** low
  - **Known gotchas:**
    - Deterministic locators only.
    - Don't match the eyebrow text: CSS `uppercase` can change `innerText`.
    - Use the hermetic runner; `npm test` against the dev DB fails the flows that assume one seeded repo.
  - **Acceptance:** `cd e2e && npm run e2e:hermetic` passes flows 05 and 08. If agent-browser is not installed, record that in the hand-off and do the same steps manually.
- **T14**
  - **Action:**
    - Run the full check matrix (Testing strategy).
    - Boot the app with `./scripts/dev.sh` and check P1 on a test PR that has all five roles; screenshot with headless Chrome (client INSIGHTS command).
    - Then run the `engineering-insights` skill. Likely entries:
      - the depcruise sub-folder role gap;
      - the first `wiring.ts`;
      - the latest-per-agent rule being duplicated on server and client;
      - the page-level run-settled refresh.
  - **Module:** server + client
  - **Type:** backend + ui
  - **Skills to use:** engineering-insights, security (final pass)
  - **Owned paths:** `server/INSIGHTS.md`, `client/INSIGHTS.md`, `INSIGHTS.md` (skill-managed appends only)
  - **Depends-on:** T1–T13
  - **Risk:** low
  - **Known gotchas:**
    - Never `docker compose down -v`.
    - Don't run `pnpm arch:baseline` (nothing legacy is fixed here).
    - No git or PR steps: the user does branching, commits and PRs.
  - **Acceptance:**
    - Every command in Testing strategy exits 0.
    - The screenshot shows five group headers in order, a "● N" counter, a file dot, and an inline card with the stripe and "blocker"/"warning" label.

## Acceptance-criteria traceability
| Criterion | Task(s) | Evidence |
|---|---|---|
| P1 five groups in order core→tests→wiring→docs→boilerplate, role label + file count | T3, T5, T10, T14 | `smart-diff-build` "returns all five groups…"; it-test order; SmartDiffView "renders non-empty groups…"; screenshot |
| P1 lock file in boilerplate | T2, T5 | classify table (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`); it-test |
| P1 docs & boilerplate collapsed on open | T10 | SmartDiffView "docs and boilerplate start collapsed…" |
| P1 after Run review, group header counts files with findings | T10, T11, T12 | "group counter shows files-with-findings"; DiffTab "counters … after invalidation"; T12 manual |
| P1 file card shows a dot | T8 | DiffViewer "file header shows a findings dot…" |
| P1 expanded file shows finding under the right line (severity, title, explanation) | T8, T9 | "renders the finding card right under its line…"; InlineFindingCard "shows severity, title, rationale…" |
| P1 Original order restores GitHub order | T11, T13 | DiffTab "Original order lists files in GitHub order…"; e2e 08 |
| P2 patterns + role order in one constants file | T2 | grep acceptance on `constants.ts` |
| P2 classifier table test incl. 3 tricky cases | T2 | `smart-diff-classify.test.ts` tricky rows |
| P2 route passes SmartDiff validation; enum extended in both copies | T1, T4, T5 | `response` schema; `SmartDiffResponse.parse` in service + it tests; `diff -r` empty |
| P2 no new model call when viewing | T4, T11 | grep shows no LLM in the module; "switching order fetches /smart-diff exactly once" |
| P2 finding line: colored stripe + severity label | T8 | "…with a stripe and the 'blocker' label" |
| P2 Accept/Dismiss work and change state | T9 | "Accept posts…and refetches"; "renders the accepted / dismissed state" |
| P2 finding off-patch shown in a block at file end | T8 | "a finding outside the patch is listed at the end of the file" |
| P2 findings hidden by the same toggle as GitHub comments | T11 | "Hide findings hides inline finding cards and GitHub comment threads" |
| P3 sticky group header | T10 | "the group header is sticky" + T14 screenshot while scrolled |
| P3 finding comment collapsible to one line | T9 | "collapses to a single header line…" |
| P3 empty state "review not run yet" instead of zero counters | T10, T11 | "no counters or dots when reviewRun is false"; DiffTab "shows 'Review not run yet'…" |
| P3 indicators update after Run review without reload | T11, T12 | DiffTab invalidation test; T12 manual |
| P3 all labels from prReview.json smartDiff | T6, T8–T11 | T6 key list; `pnpm lint`; review: no string literals in JSX of new files |
| Extra 1 docs/boilerplate open if they have findings | T10 | "a docs group with a finding starts expanded" |
| Extra 2 Hide/Show findings button in header | T11 | DiffTab hide/show test |
| Extra 3 several findings on one line → separate cards; latest review per agent | T3, T8, T11 | "several findings on one line…"; latest-per-agent cases (server + client) |
| Extra 4 group counter = files with findings | T10 | "2 findings in one file count as 1" |
| Extra 5 order switch = no network/LLM call | T11 | "switching order twice fetches /smart-diff exactly once" (state, not URL) |
| Extra 6 default view Smart order | T11, T13 | "defaults to Smart order…"; e2e 08 |

## Testing strategy
- **server** (from `server/`):
  - `pnpm exec vitest run --exclude '**/*.it.test.ts'`: classify table, build, service, contracts, no-DB route 422.
  - `pnpm exec vitest run .it.test`: Docker; includes `smart-diff.it.test.ts`.
  - `pnpm typecheck`.
  - `pnpm arch:check`, plus `pnpm -s exec depcruise src/modules/smart-diff --config .dependency-cruiser.cjs --no-ignore-known --output-type err-long` (must report 0 errors).
- **client** (from `client/`): `pnpm test` (vitest + jsdom, fetch mocked) · `pnpm typecheck` · `pnpm lint` (Biome a11y).
- **reviewer-core** (from `reviewer-core/`): `npm run typecheck`, because the shared contract changed.
- **shared mirror:** `diff -r server/src/vendor/shared client/src/vendor/shared` prints nothing.
- **e2e** (from `e2e/`): `npm run e2e:hermetic` (flows 05 and 08).
- **manual** (T12/T14):
  - `./scripts/dev.sh`;
  - a test PR with all five roles;
  - run a review and watch the counters update on the Files changed tab without a reload;
  - Accept/Dismiss inline;
  - Hide/Show;
  - Smart ↔ Original with the browser Network panel open (no request on toggle);
  - a headless-Chrome screenshot.

## Risks & mitigations
- **Rule duplicated on server and client** ("latest review per agent"). Mitigation: identical test cases in `smart-diff-build.test.ts` and `DiffTab/helpers.test.ts`. The UI reads only the client copy, so the UI stays self-consistent.
- **Toggle default changes for GitHub comments.** A PR with findings now opens with GitHub comment threads visible too, because one toggle governs both (P2). PRs without findings keep today's hidden default (override pattern). Flag this to the user. If they want comments always hidden at first, split into two states behind the same button.
- **Stale smart-diff vs `pr.files`.** `GET /pulls/:id` deletes and re-inserts `pr_files` without a transaction, so a concurrent smart-diff read can see a partial set. Mitigation: the client walks `pr.files` and falls back to `core` for unknown paths. Nothing is ever dropped.
- **Root-anchored `dist/**` / `build/**`** (literal glob semantics). Nested `packages/x/dist/` files classify as core. Making them match at any depth is a one-line change in `constants.ts` plus one table row. This is not done now, because a source folder named `build/` would then be collapsed and hidden.
- **`package.json` → core.** It is not in the spec's lists. The decision is pinned in the table test, and moving it to wiring is a one-line change.
- **Findings citing a file that is not in `pr.files`** are not shown in the diff; they remain on the Agent runs tab. Grounding normally prevents this.
- **Worktree depcruise noise** (root INSIGHTS). Judge layering by the module-scoped depcruise command, not by legacy edges reported by `arch:check`.
- **Seeded PR #482 has `patch: null` files.** Its findings show only in the "outside this diff" block. Use a real imported PR with all five roles for the P1 check.
- **Security:**
  - The route is tenant-scoped (PR lookup and reviews filtered by `workspaceId`), with uuid-validated params (`IdParams`).
  - No user input reaches a RegExp.
  - No LLM or GitHub call.
  - Finding text renders through the existing `Markdown` primitive (react-markdown, no raw HTML).
  - The global rate limit applies.
- **Out of scope:** pseudocode summaries, the split nudger UI (`largeTitle`/`largeBody` stay unused), and moving the legacy reviews hooks to factories.

## Red-flags check
- [x] Every requirement maps to a task (R1→T2 · R2→T1 · R3→T3–T5 · R4→T10 · R5→T11 · R6→T8–T10 · R7→T11 · R8→T10/T11 · R9→T11/T12 · R10→T11 · R11→T10 · R12→T6 · R13→T2–T5, T8–T11, T13)
- [x] Dependencies form a DAG (no cycles); see the diagram
- [x] Concurrent tasks have non-overlapping Owned paths (server T2–T5 vs client T6–T12 are disjoint; within a track each file has exactly one owner)
- [x] Every Acceptance is measurable (named tests, commands with exit codes, grep results, observable UI within a stated time)
- [x] Edit to an existing shared contract called out explicitly (`SmartDiffRole` widening, both copies, reviewer-core typecheck)
