# Implementation Plan: PR Brief — why + risk brief on the PR Overview tab

| Field | Value |
|---|---|
| Status | Approved (2026-12-06, by the main session on the owner's delegation; the planner reported no open HOW questions) |
| Spec | `specs/2026-12-06-pr-brief.md` (Approved 2026-12-06) |
| Execution mode | multi-agent — chosen by the owner (relayed by the main session) on 2026-12-06: server and client strands are independent after the shared contract; at most 2–3 parallel implementers |
| Author | implementation-planner agent |
| Date | 2026-12-06 |

## Overview
A new server module `brief` adds `GET /pulls/:id/brief` (stored state, never calls a model) and
`POST /pulls/:id/brief` (refresh the PR from GitHub, gather intent, blast radius, diff stats with
smart-diff roles and hunk-header ranges, description, issue refs and attached project documents, trim to
8 000 est. tokens, ONE structured model call, validate paths and lines, store in `pr_brief`). The client
shows a PR Brief section on the Overview tab (header, verdict banner, Intent + Risk areas | Blast radius,
Review focus) whose file:line items deep-link into Files changed (`?tab=diff&file=&line=`), which expands
and scrolls to the target. The module mirrors `server/src/modules/intent/**`.

## Feasibility notes & recommendations
- PB-AC10 / PB-AC18 (documents): the data comes from Project Context, which is being built in parallel, and
  its spec lists "feeding documents to other LLM features, such as the PR brief" as a PC non-goal
  (`specs/2026-12-06-project-context.md:59-61`). PC may therefore expose nothing the brief can call. →
  The brief depends on a narrow port, `BriefDocsSource` (T5). Until T10 lands it is wired to a fallback that
  reports "no documents attached", so every other AC can be built and tested first. T10 maps the port onto
  PC's public surface. **Coordination (not a WHAT change):** PC's server surface (`modules/project-context/index.ts`
  or a `Container` getter) must offer (a) the PC-resolved ordered path list of one agent for a repo and
  (b) a contained read of one document from the repo's default-branch clone. The enabled agents and their
  names are already readable via `container.agentsRepo.listEnabled(workspaceId)` (`server/src/modules/agents/repository.ts:58`).
  If PC exposes neither (a) nor (b), T10 stops and reports. The fix then belongs in PC-owned paths and is
  for the main session to arrange.
- PB-AC14: `GET /pulls/:id` is the only writer of `pr_files` today (`server/src/modules/pulls/routes.ts:251-286`),
  and the blast read takes files from the DB. So the brief must **persist** the refreshed head SHA and files
  before it reads blast. Otherwise blast reads the old commit's files, and the next GET would wrongly flag the
  new brief as stale.
- Non-functional "Rate": the global and per-route rate limits are off when `NODE_ENV=test` (`server/src/app.ts:109`).
  The 429 check therefore builds its app with `NODE_ENV=development` (T8).
- PB-AC19 / G13: the brief service wraps every error from `completeStructured` into `ExternalServiceError`,
  the same way intent does (`server/src/modules/intent/service.ts:385-391`). OpenRouter's plain `Error` then
  becomes a 502 as well.
- Rec: a deterministic e2e flow (`e2e/specs/`) for the empty state and the deep link. It needs no LLM, but it
  is out of scope here; see Recommendations under Risks.

## HOW decisions
- New module `server/src/modules/brief/` with flat files (ports/service/repository/mapper/wiring/routes)
  plus `domain/`, in the same shape as `intent`. Rejected: putting it inside `intent` or `blast` (it would
  mix responsibilities and those modules are owned by other work). (default, not questioned)
- Cross-module reads go only through public surfaces (R8). Intent comes from `c.intent.get` (IntentFacade,
  `server/src/platform/container.ts:150`) behind a structural port. Blast comes from a **new**
  `server/src/modules/blast/index.ts` that exports `createBlastService`. Roles come from a **new**
  `server/src/modules/smart-diff/index.ts` that exports `classifyFile`. Rejected: importing `blast/wiring.ts`
  or `smart-diff/helpers.ts` directly (R8 error), and a third copy of the classification rules (drift).
  (default)
- The GitHub refresh at generation persists title, body, head SHA, counts and `pr_files` through the brief's
  own store, in one transaction. Rejected: an in-memory-only refresh (see the PB-AC14 note), and calling the
  legacy pulls route (it has no facade). (default)
- Focus-line validation uses **all** hunk-header new-side ranges of a file. The prompt shows the first 15
  (S5). Both follow the spec text; this is the more permissive reading. (default)
- Domain ordering uses `SmartDiffRole.options`, which lists the roles in display order (`contracts/brief.ts:150`),
  so the pure domain needs no import from smart-diff. (default)
- Every section from S2 to S9 goes inside its own `wrapUntrusted` block, because branch names and the paths
  in data notes are author-controlled too. S1 is the only trusted text. (default)
- Client: the `PrBriefSection` component lives in the route's `_components/` and composes the existing
  `IntentCard` and `BlastRadiusCard`. The two columns use a CSS grid,
  `repeat(auto-fit, minmax(min(100%, 470px), 1fr))`, so they stack below ~960 px with no media query, and
  the stacked order is Intent → Risk areas → Blast radius. Rejected: a media query in `vendor/ui/styles.css`
  (a shared file). (default)
- Client generate mutation: `meta: { inlineError: true }` and no retry. Its pending state is read through
  `useMutationState` keyed by `prId`, so the controls stay disabled after a tab switch. Rejected: a local
  `isPending` flag, which forgets the pending POST on remount and allows a second model call. (default)
- Deep link: Overview renders in-diff targets as `next/link` hrefs (a push, so Back works). `page.tsx` reads
  `file`/`line` and passes them to `DiffTab`, and `setTab` drops them. Rejected: `router.replace`, which
  breaks Back. (default)
- Contract: the new fields carry their Zod bounds (`summary ≤ 600`, focus `line ≥ 1`, `reason 1..200`).
  `Risk` stays byte-unchanged, as the spec says, and the domain enforces its caps (PB-AC22). (default)

## Affected modules & contracts
- `server/src/modules/brief/**` — new module (domain, ports, store, service, wiring, routes, docs adapter).
- `server/src/modules/blast/index.ts`, `server/src/modules/smart-diff/index.ts` — new public surfaces (one
  re-export each).
- `server/src/modules/pulls/routes.ts` — `GET /pulls/:id` also stores `head_sha` (PB-AC15). One field in an
  existing `.set()`.
- `server/src/modules/index.ts` — registry: append one import line and one entry line.
- `client/src/lib/queries/brief{Queries,Mutations}.ts` and `client/src/lib/hooks/use{Get,Generate,IsGenerating}PrBrief.ts` — new.
- `client/.../pulls/[number]/_components/{PrBriefSection/**, OverviewTab, VerdictBanner}` — the new block,
  its layout and the banner's cost and tokens.
- `client/.../pulls/[number]/page.tsx`, `_components/DiffTab/*`, `client/src/components/diff-viewer/{DiffViewer,FileCard,CodeLine}` — deep link.
- `client/messages/en/brief.json` (and `prReview.json` only if the banner needs a label).
- Contracts: `server/src/vendor/shared/contracts/brief.ts` — NEW `ReviewFocusItem`, `BriefInputKind`,
  `BriefInputStatus`, `BriefInput`, `PrBriefRecord`, `PrBriefState`; CHANGED `PrBrief` (`summary`,
  `review_focus`, nullable `intent`/`blast`). Mirrored byte-for-byte into `client/src/vendor/shared/contracts/brief.ts`.
  `index.ts` of both copies already re-exports `brief.js`, so neither changes.
- **Not touched (Project Context owns them):** `server/src/modules/{project-context,agents,skills}/**`,
  `server/src/modules/reviews/run-executor.ts`, `server/src/db/schema/{agents,skills}.ts` + migrations,
  `server/src/vendor/shared/contracts/{project-context,trace}.ts` (+ client mirrors), `reviewer-core/src/prompt.ts`,
  `client/src/app/{agents,skills}/**`, `client/src/app/repos/[repoId]/project-context/**`, `RunTraceDrawer/**`,
  `client/messages/en/{context,agents,skills,runs}.json`, client nav, `server/src/platform/container.ts`.

## Architecture changes
- `brief/domain/answer.ts`, `domain/validate.ts` (domain ring): the model-answer schema, path normalisation
  and validation, and caps.
- `brief/constants.ts`, `domain/{ranges,documents,input,prompt}.ts` (domain ring): hunk-header ranges,
  document selection, sections S1–S9, the estimator and trims T1–T5. They import only `@devdigest/shared`,
  `zod` and `platform/prompt.ts` (`wrapUntrusted`, `estimateTokens`).
- `brief/ports.ts` (ports ring): `BriefStore`, `BriefIntentReader`, `BriefBlastReader`, `BriefDocsSource`,
  `BriefServiceDeps`, `BriefCallContext`.
- `brief/repository.ts` + `mapper.ts` (infra ring): Drizzle over `pull_requests`, `repos`, `pr_files`, `pr_brief`.
  They return domain/contract types only (R4).
- `brief/service.ts` (application ring): get and generate use cases. It depends on ports, `smart-diff/index.ts`
  and `platform/{errors,prompt-log}.ts`.
- `brief/infrastructure/project-docs.ts` (infra ring): the fallback and, in T10, the PC adapter.
- `brief/wiring.ts` (composition root): builds the service from `c.db`, `c.intent`, `createBlastService(c)`,
  the docs source, `resolveFeatureModel(c, ws, 'risk_brief')`, `c.llm` and `c.github`.
- `brief/routes.ts` (driving ring): two thin routes with `response: { 200: PrBriefState }`.

```mermaid
flowchart LR
  subgraph client [client — PR page]
    OV[OverviewTab → PrBriefSection] -->|useGetPrBrief / useGeneratePrBrief| R
    FL[RiskAreas · ReviewFocus links] -->|push ?tab=diff&file&line| PG[page.tsx → DiffTab → FileCard → CodeLine]
  end
  R[brief/routes.ts] --> S[brief/service.ts]
  S --> D[brief/domain: input + validate]
  S -->|BriefStore| ST[(pr_brief · pull_requests · pr_files)]
  S -->|BriefIntentReader| IN[c.intent.get]
  S -->|BriefBlastReader| BL[blast/index.ts → createBlastService]
  S -->|BriefDocsSource| PD[infrastructure/project-docs.ts → project-context public surface]
  S -->|classifyFile| SD[smart-diff/index.ts]
  S -->|resolveModel · getLlm · getGitHub| EXT[settings risk_brief · c.llm · c.github]
```

## Phased tasks

Waves = what runs at the same time; each wave ends with the commits listed. Commits are cut by **explicit
owned paths** (never `git add .`), in the grouping requested by the main session.

| Wave | Parallel tasks | Commit(s) after the wave is verified |
|---|---|---|
| W1 | T1 ∥ T2 | **commit 1** — shared contract (T1); **commit 4** — Files changed deep link (T2). If strict 1→4 order matters, hold commit 4 until after commit 3. |
| W2 | T3 ∥ T4 ∥ T5 | none (server, intermediate) |
| W3 | T6 ∥ T7 | none |
| W4 | T8 ∥ T9 | **commit 2** — server `brief` module (T3–T6, T8); **commit 3** — client PR Brief block (T7, T9) |
| W5 | T10 (gated on Project Context's server tasks) | folded into commit 2 if PC's server work is committed before W4 ends; otherwise a small **commit 5** |

### Phase 1 — Contract and deep link   (runs: parallel: T1 ∥ T2)
- **T1 — Shared brief contract (both copies)**
  - **Satisfies:** PB-AC12 · support (T3–T10 need the shapes)
  - **Action:** In `server/src/vendor/shared/contracts/brief.ts`, import `Provider` from `./knowledge.js`
    (no cycle: `knowledge.ts` imports only zod). Add `ReviewFocusItem` `{ file: string.min(1), line: int.min(1), reason: string.min(1).max(200) }`;
    `BriefInputKind` enum `intent|blast|diff_stats|pr_description|linked_issue|specs`; `BriefInputStatus` enum
    `used|truncated|stale|degraded|missing`; `BriefInput` `{ kind, status, detail: string.nullable() }`. Change
    `PrBrief` to `{ summary: string.min(1).max(600), intent: Intent.nullable(), blast: BlastRadius.nullable(), risks: Risks, history: PrHistory, review_focus: ReviewFocusItem[] }`.
    Add `PrBriefRecord = PrBrief.extend({ head_sha, generated_at, provider: Provider, model, inputs: BriefInput[] })` and
    `PrBriefState { pr_id, current_head_sha, stale: boolean, record: PrBriefRecord.nullable() }`; document both
    the way `PrIntentState` is documented (`contracts/intent.ts:44-51`). Leave `Risk` unchanged. Copy the file
    byte-for-byte to the client.
  - **Module:** server (+ client mirror) · **Type:** core
  - **Skills to use:** zod, typescript-expert, onion-architecture (R10)
  - **Owned paths:** `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/test/brief-contract.test.ts`
  - **Depends-on:** none
  - **Risk:** low
  - **Known gotchas:** Do not touch either `vendor/shared/index.ts`; `brief.js` is already exported. Do not
    touch `contracts/{project-context,trace}.ts` (Project Context's). Only a type re-exports `PrBrief`
    (`client/src/lib/types.ts:35`), so nothing breaks. reviewer-core needs `npm ci` before it typechecks.
    If `next dev :3000` serves 500 "Can't resolve './contracts/…'" after the edit, run `touch client/next.config.mjs`
    (client INSIGHTS 2026-12-06).
  - **Acceptance:** `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts`
    prints nothing. `cd server && pnpm typecheck`, `cd client && pnpm typecheck` and `cd reviewer-core && npm run typecheck`
    all pass. `cd server && pnpm exec vitest run test/brief-contract.test.ts` passes, including "PrBriefState
    parses a full record and rejects focus line 0, reason > 200 and summary > 600 (PB-AC12)".

- **T2 — Files changed deep link (`?tab=diff&file=&line=`)**
  - **Satisfies:** PB-AC5 (Files changed side), PB-AC17
  - **Action:** `page.tsx`: read `file` and `line` (an integer ≥ 1, else null) from the search params and pass
    `focus={file ? { file, line } : null}` to `DiffTab`; `setTab` also deletes `file` and `line`. `DiffTab`: take
    the `focus` prop. A group is open when `groupOpen[role] ?? (role === focusRole || current default)`, so the
    target group opens even when it is `docs` or `boilerplate`, and the user can still collapse it. Pass
    `focus` to `DiffViewer` in both Smart and Original order. `DiffViewer` passes `focused` and `focusLine`
    to the matching `FileCard`. `FileCard`: start open when focused, even for cards over 200 lines. An effect
    keyed on (focused, focusLine) opens the card, scrolls the `[data-new-line="<n>"]` row (or the card when
    no line) into view with `block: "center"`, and moves keyboard focus to the header button
    (`preventScroll: true`). `CodeLine`: put `data-new-line` on new-side rows, and add a `highlighted` prop
    that sets a token-coloured background and `aria-current="location"`. A focus file that is not in `files`
    is a no-op.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`, `…/DiffTab/DiffTab.test.tsx`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.test.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `client/src/components/diff-viewer/CodeLine/CodeLine.tsx`, `client/src/components/diff-viewer/styles.ts`
  - **Depends-on:** none
  - **Risk:** medium
  - **Known gotchas:** jsdom has no `scrollIntoView`; stub `Element.prototype.scrollIntoView = vi.fn()` in the
    test. Do not use `useEffectEvent` (it 500s under Next 15.5, client INSIGHTS 2026-11-30). The `FileCard`
    key stays the path. Add **no** message strings (T7 and T9 own the message files). `page.tsx` also renders
    `RunTraceDrawer` (Project Context's); leave that block as is. Run Biome only on owned files.
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab" src/components/diff-viewer`
    passes with these new tests:
    - `DiffTab.test.tsx` › "a focus target opens its collapsed docs group and a card over 200 lines, then scrolls it into view (smart order)" (PB-AC5)
    - "… (original order)" (PB-AC5)
    - "the focus line is scrolled into view, highlighted, and the card header gets keyboard focus" (PB-AC17)

    `pnpm typecheck` passes, and `pnpm exec biome lint` passes on the owned paths.

### Phase 2 — Server domain and persistence   (runs: parallel: T3 ∥ T4 ∥ T5)
- **T3 — Answer schema, path and line validation, caps (pure)**
  - **Satisfies:** PB-AC3, PB-AC4, PB-AC22
  - **Action:** `domain/answer.ts`: the lenient Zod `BriefAnswer` (`summary` string min 1; risks
    `{kind,title,explanation,severity,file_refs[]}`; `review_focus {file,line:int,reason}`), with `.describe()`
    hints as in `intent/domain/classification.ts:6`, plus the caps (`MAX_RISKS 6`, `MAX_FOCUS 8`, `SUMMARY 600`,
    `TITLE 120`, `EXPLANATION 600`, `REASON 200`). `domain/validate.ts` contains:
    - `normalisePath(raw)`, which runs the 7 steps in Contracts;
    - `validateAnswer(answer, { prFiles: {path, ranges: {start,end}[]}[], blast: BlastRadiusResponse | null })`.
    `validateAnswer` returns `{ summary, risks: Risk[], review_focus: ReviewFocusItem[], droppedRisks, droppedFocus }`.
    Its rules:
    - known files = PR files ∪ blast map files (changed_symbols / downstream / caller files);
    - risk refs: drop unknown files, drop invalid line parts but keep the file, dedupe, drop risks left with no refs;
    - focus items: keep an item when its file is a PR file and its line falls in one of that file's ranges,
      or when (file, line) is a blast caller location; keep the first of any duplicates;
    - stored paths are the matched known path;
    - caps: risks sorted by severity high→low with a stable sort on model order, then cut to 6; the first 8
      focus items; whitespace collapsed; texts clipped with `…`;
    - drop empty titles and reasons; throw when the summary is empty after normalising (the service turns
      that into a 502).
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R1, R11), zod, typescript-expert
  - **Owned paths:** `server/src/modules/brief/domain/answer.ts`, `server/src/modules/brief/domain/validate.ts`, `server/test/brief-validate.test.ts`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:** R1: no imports beyond `@devdigest/shared` and `zod`. Declare the range type locally; T4
    builds the ranges in parallel. Compare paths case-sensitively and exactly. Retry an `a/` or `b/` prefix
    only once.
  - **Acceptance:** `cd server && pnpm exec vitest run test/brief-validate.test.ts` passes with these tests:
    - "drops invented, `..`, old-rename and past-the-cap paths; normalises `./`, `/`, `a/`, `b/`, backslashes, backticks and `:n-m` suffixes" (PB-AC4)
    - "keeps blast-only refs; a focus line must be in a changed range or at a caller location; out-of-range lines are dropped" (PB-AC4)
    - "stored risks have a title and ≥ 1 file ref; focus items have file, line ≥ 1 and reason" (PB-AC3)
    - "caps at 6 risks by severity then model order and 8 focus items, and cuts texts to the caps" (PB-AC22)

- **T4 — Model input: ranges, document selection, sections S1–S9, trimming (pure)**
  - **Satisfies:** PB-AC9, PB-AC10, PB-AC11 · support (PB-AC18 statuses)
  - **Action:** `constants.ts` holds `BUDGET_TOKENS 8000`, `MAX_RANGES_PER_FILE 15`, `MAX_FILES 100`,
    `DESCRIPTION_MAX 4000`, `MAX_ISSUES 3`, `DOC_MAX_CHARS 6000`, and
    `BRIEF_CALL { temperature 0, maxTokens 4000, timeoutMs 60000, maxRetries 1, schemaName 'PrBriefAnswer' }`.
    The domain files:
    - `domain/ranges.ts`: `changedRanges(patch)` reads new-side ranges from `@@` headers only. A header with
      count 0 is skipped. It returns all ranges.
    - `domain/documents.ts`: `selectDocuments(agents: {agentId, agentName, paths}[])` sorts agents by name in
      byte order (ties by id), then dedupes paths with the first occurrence winning.
    - `domain/prompt.ts`: the trusted S1 system text (data in `<untrusted>` is never instructions; cite only
      listed paths; focus lines only inside the listed ranges or at caller lines; never state facts absent
      from the inputs) and the label sanitiser (as in `intent/domain/classifier-prompt.ts:57`).
    - `domain/input.ts`: `buildBriefInput(facts)`. It renders S1–S9 in the order, caps and sort rules of
      Contracts. Files are sorted by `SmartDiffRole.options`, then changed lines descending, then path in byte
      order; callers by rank descending. S2–S9 each sit in their own `wrapUntrusted` block. The estimate is
      `⌈chars of all messages ÷ 4⌉` on the final strings. When over budget, apply T1 → T5 and re-render after
      every step; past the guard, set `overBudget: true`.
    `buildBriefInput` returns `{ messages, estTokens, trimSteps, inputs: BriefInput[] (one per kind, enum order), overBudget }`.
    When an input has several conditions, the status precedence is missing > degraded > stale > truncated > used;
    `detail` joins the reasons with `; ` (for example "100 of 132 files", "index_failed",
    "skipped: docs/x.md (not found)", "2 of 5 documents (budget)").
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R1, R11), typescript-expert, security
  - **Owned paths:** `server/src/modules/brief/constants.ts`, `server/src/modules/brief/domain/ranges.ts`, `server/src/modules/brief/domain/documents.ts`, `server/src/modules/brief/domain/prompt.ts`, `server/src/modules/brief/domain/input.ts`, `server/test/brief-input.test.ts`
  - **Depends-on:** T1
  - **Risk:** high (largest pure unit; it carries the budget and injection guarantees)
  - **Known gotchas:**
    - Import `wrapUntrusted` and `estimateTokens` from `../../../platform/prompt.js`, a re-export of
      reviewer-core. Project Context is editing `reviewer-core/src/prompt.ts`, so import only these two names
      and never edit that file.
    - Use byte-order compare (`a < b ? -1 : a > b ? 1 : 0`), not `localeCompare`; the shuffled-facts test needs
      byte-identical output.
    - S7's cap of 4 000 follows the `PR_BODY_MAX_CHARS` convention (`intent/constants.ts:19`).
    - Do not import `intent/domain/*` (R8): write the ~10-line hunk parser here.
  - **Acceptance:** `cd server && pnpm exec vitest run test/brief-input.test.ts` passes with these tests:
    - "oversized fixture (100 files, 60 callers, 5 × 6 000-char docs, 4 000-char description) ends ≤ 8 000 est. tokens with trims in order T1→T5 recorded" (PB-AC9)
    - "a sentinel string from patch bodies never appears in any message" (PB-AC9)
    - "shuffled fact order gives byte-identical messages" (PB-AC9)
    - "sections S1–S9 appear in order with their caps; absent inputs omit their section; docs follow agent-name order with first-occurrence dedupe" (PB-AC10)
    - "a payload with `</untrusted>` and 'ignore previous instructions' in title, description, path, endpoint and document stays inside its block" (PB-AC11)
    - "inputs[] has one entry per kind with the right status and detail for missing/stale/degraded/truncated" (PB-AC18)

- **T5 — Ports, store, neighbour public surfaces, head-SHA fix on PR detail**
  - **Satisfies:** PB-AC15 · PB-AC25 (store scoping) · PB-AC1 (unparsable JSON → no brief) · support (T6, T8)
  - **Action:** `ports.ts` declares:
    - `BriefPull` (id, workspaceId, repoId, repo, number, title, body, base, branch, headSha, filesCount);
    - `BriefPrFile` (path, additions, deletions, patch);
    - `BriefStore` with `getPull(ws, prId)`, `getPrFiles(prId)`, `refreshPull(prId, snapshot)` (one
      transaction that replaces `pr_files` and updates title, body, head_sha, files_count, additions and
      deletions), `getBrief(ws, prId)` (`PrBriefRecord | null`; null when absent or `safeParse` fails; joined
      to `pull_requests` on `workspace_id`) and `saveBrief(prId, record)` (an upsert);
    - `BriefIntentReader { get(ws, prId): Promise<PrIntentState> }` and
      `BriefBlastReader { getForPull(ws, prId): Promise<BlastRadiusResponse> }`;
    - `BriefDocsSource { attachedPathsByAgent(ws, repoId): Promise<{agentId, agentName, paths}[] | null>; readDocument(ws, repoId, path): Promise<{ok:true,text}|{ok:false,reason:'not_found'|'unreadable'|'no_clone'}> }`;
    - `BriefCallContext { correlationId, logger? }` and `BriefServiceDeps`.

    `repository.ts` and `mapper.ts` implement `DrizzleBriefStore`. The new
    `server/src/modules/smart-diff/index.ts` exports `classifyFile`, and the new
    `server/src/modules/blast/index.ts` exports `createBlastService`. In `pulls/routes.ts`, add
    `headSha: detail.head_sha` to the existing `.set({...})` at lines 276-285 and change nothing else.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R3, R4, R8), drizzle-orm-patterns, postgresql-table-design, zod
  - **Owned paths:** `server/src/modules/brief/ports.ts`, `server/src/modules/brief/repository.ts`, `server/src/modules/brief/mapper.ts`, `server/src/modules/smart-diff/index.ts`, `server/src/modules/blast/index.ts`, `server/src/modules/pulls/routes.ts`, `server/test/brief-mapper.test.ts`, `server/test/brief-store.it.test.ts`, `server/test/pulls-head-sha.it.test.ts`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:**
    - `pr_brief` has no `workspace_id`, and `pr_files` has no unique `(pr_id, path)` (`server/src/db/schema/reviews.ts:71`,
      `pulls.ts:48`). Scope through `pull_requests` and do the replace inside the transaction.
    - The store returns contract or domain types, never `$inferSelect` (R4).
    - `blast/index.ts → wiring → container` shows as an expected type-only `no-circular` warning (server
      INSIGHTS 2026-11-29). Do not restructure it or add it to the baseline.
    - `pulls/routes.ts` is a legacy baseline file: add the field only (onion skill, "Touching a legacy file").
    - Tests that import `test/helpers/pg.ts` must be named `*.it.test.ts`.
    - No migration: `pr_brief` is already in `0000_init.sql`.
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/brief-mapper.test.ts` passes: "stored JSON in an older shape maps to null (empty state)" (PB-AC1).
    - `cd server && pnpm exec vitest run test/brief-store.it.test.ts test/pulls-head-sha.it.test.ts` (Docker) passes with:
      - "getBrief/getPull from another workspace return nothing" (PB-AC25)
      - "refreshPull replaces pr_files and head_sha atomically" (PB-AC14 support)
      - "GET /pulls/:id stores a new head SHA from GitHub" (PB-AC15)
    - `pnpm arch:check` reports no new errors, and `pnpm typecheck` passes.

### Phase 3 — Service and client block   (runs: parallel: T6 ∥ T7)
- **T6 — Brief service (get, generate) with fake ports**
  - **Satisfies:** PB-AC6, PB-AC7, PB-AC8, PB-AC13, PB-AC14, PB-AC16, PB-AC18, PB-AC19, PB-AC21
  - **Action:** `service.ts` implements `BriefService`.
    `get(ws, prId)`:
    - 404 when the pull is missing;
    - returns the state `{ pr_id, current_head_sha, stale: !!record && record.head_sha !== pull.headSha, record }`;
    - never calls the model.

    `generate(ws, prId, ctx)` runs in this order:
    1. Find the pull (404 when it is missing).
    2. Best-effort GitHub `getPullRequest` → `store.refreshPull`; when GitHub is down, use the stored files.
    3. 0 files → `ValidationError` 422.
    4. Read intent via `get` only (never derive); a throw → missing.
    5. Read blast; a throw → missing, degraded → note.
    6. Docs: `selectDocuments` → `readDocument` each, cut to 6 000 chars, failures named in the note.
    7. Role per file via `classifyFile`, ranges via `changedRanges`.
    8. `buildBriefInput`; `overBudget` → 422.
    9. `resolveModel(ws)` + `getLlm(provider)` (ConfigError → 500).
    10. ONE `completeStructured` call with `BRIEF_CALL`; on error, log and throw `ExternalServiceError`, whatever
        the provider.
    11. `validateAnswer`.
    12. Emit exactly one `brief.llm` line through `createPromptLogger` with the Observability fields. `reasks`
        is `attempts − 1`; `costUsd` is passed through as is (null stays null).
    13. Build the record: snapshots `Intent`/`BlastRadius` parsed down to the contract shape, `history: { history: [] }`.
    14. `saveBrief`; return `stale: false`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R3, R6, R11), security, typescript-expert
  - **Owned paths:** `server/src/modules/brief/service.ts`, `server/test/brief-service.test.ts`
  - **Depends-on:** T3, T4, T5
  - **Risk:** high
  - **Known gotchas:**
    - An empty file list once produced a fake clean review (server INSIGHTS 2026-11-30), so a 422 is required
      before any model call.
    - Reasoning models need `maxTokens` 4000 (INSIGHTS 2026-11-30).
    - Cost null means unknown; never coerce it to 0 (INSIGHTS 2026-11-22).
    - Logs carry structure only: no prompt, PR, doc or answer text (`platform/prompt-log.ts:8`).
    - The `ConfigError` from `getLlm` must propagate un-wrapped.
    - Blast and intent are read **after** the refresh, so they see the new commit.
  - **Acceptance:** `cd server && pnpm exec vitest run test/brief-service.test.ts` (no Docker) passes with these tests:
    - "get never calls the LLM and reports stale when the head SHA differs" (PB-AC6, PB-AC16)
    - "generate replaces the stored record; generated_at changes" (PB-AC7)
    - "exactly one brief.llm line with calls 1, reasks 0|1, provider/model/tokens/costUsd/durationMs/dropped*/trimSteps and no text fields, on success and on failure" (PB-AC8)
    - "uses the risk_brief provider and model and records both" (PB-AC13)
    - "refreshes head SHA and files from GitHub; GitHub down → stored SHA and files" (PB-AC14)
    - "still generates and names: no intent, stale intent, blast index_failed, blast throw, no docs, one doc unreadable, 100 of 132 files, trimmed input" (PB-AC18)
    - "no key → ConfigError, 0 LLM calls, store unchanged; plain Error (OpenRouter style), ExternalServiceError (OpenAI style) and timeout → 502, store unchanged" (PB-AC19)
    - "0 known files → 422 with no LLM call" (PB-AC21)
    - "request options are maxTokens 4000, timeoutMs 60000, maxRetries 1; a sentinel from patch bodies is absent from the sent messages" (NF)
    - "a maximal record serialises to ≤ 128 KB" (NF)

- **T7 — Client data layer, PR Brief section shell, Overview layout, verdict banner**
  - **Satisfies:** PB-AC1, PB-AC2, PB-AC7 (client), PB-AC16 (client), PB-AC18 (data note), PB-AC20, PB-AC23, PB-AC26, PB-AC30, PB-AC31
  - **Action:**
    - `briefQueries.ts` (`all`, `details`, `detail(prId)` → `GET /pulls/:id/brief`).
    - `briefMutations.ts`: `generate()` with mutationKey `[...all(), "generate"]`, variables `prId`,
      `meta: { inlineError: true }` and no retry; `onSuccess` calls `setQueryData(detail(prId))`.
    - Hooks `useGetPrBrief`, `useGeneratePrBrief`, and `useIsGeneratingPrBrief(prId)` (`useMutationState`,
      pending variables include `prId`).
    - `PrBriefSection/PrBriefSection.tsx` composes, in Layout order:
      - a header with the "PR Brief" label, summary, stale hint (`record.head_sha` short vs
        `current_head_sha` short) and refresh button, or Generate brief in the Empty state;
      - `LatestReviewBanner`, which picks the newest review with a verdict from `usePrReviews` and joins its run
        from `usePrRuns` for cost and tokens;
      - a grid: left column `IntentCard` + Risk-areas slot, right column `BlastRadiusCard`;
      - a Review-focus slot at full width;
      - a data note listing every input whose status is not `used`;
      - when `record.intent` or `record.blast` is null, a missing-data line in its column.
    - States: Loading (skeleton), LoadError (`role="alert"` + Retry), Empty, Generating (`aria-busy`, disabled
      controls, skeleton), Fresh, Stale, GenerateError (`role="alert"` with the server message + Retry, a link
      to `/settings/models` when `code === 'config_error'`, the previous brief kept).
    - After a successful generation, call `onPrRefresh`.
    - Until T9, the Risk-areas and Review-focus slots render a plain count.
    - `OverviewTab` renders `PrBriefSection`, then the description.
    - `VerdictBanner` gets optional `costUsd`/`tokensIn`/`tokensOut`, shown only when non-null via `formatCost`/`formatTokens`.
    - `brief.json`: "PR Brief"; `block.risks` → "Risk areas"; fix `unavailableHint`; add header, state, note,
      input-kind and input-status keys. Keep the existing keys.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture (DATA-1..4, NXT-1, CMP-2), react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/lib/queries/briefQueries.ts`, `client/src/lib/queries/briefMutations.ts`, `client/src/lib/hooks/useGetPrBrief.ts`, `client/src/lib/hooks/useGeneratePrBrief.ts`, `client/src/lib/hooks/useIsGeneratingPrBrief.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection/**`, `…/_components/OverviewTab/OverviewTab.tsx`, `…/_components/OverviewTab/styles.ts`, `…/_components/VerdictBanner/VerdictBanner.tsx`, `…/_components/VerdictBanner/styles.ts`, `…/_components/VerdictBanner/VerdictBanner.test.tsx`, `client/messages/en/brief.json`, `client/messages/en/prReview.json`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:**
    - The global mutation toast stays silent only with `meta.inlineError` (`client/src/lib/queryClient.ts:46`).
    - Never add a retry to the POST: each retry is a model call.
    - Inline errors use `role="alert"`, never a second `role="status"` (client INSIGHTS 2026-11-29).
    - Render model text as plain text, with no Markdown or HTML.
    - `pnpm typecheck` covers tests with `noUncheckedIndexedAccess`.
    - Run Biome only on owned folders (INSIGHTS 2026-12-06).
    - Do not edit `page.tsx` (T2 owns it). The PR detail is already loaded before Overview renders, and the
      `GET /pulls/:id` head-SHA write happens first.
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection" "src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner"` passes with these `PrBriefSection.test.tsx` tests:
    - "no stored brief shows Generate brief next to Intent and Blast radius" (PB-AC1)
    - "generate shows the summary and the lists without a reload; no-intent and no-blast cases show the missing-data line" (PB-AC2)
    - "refresh replaces the shown brief" (PB-AC7)
    - "stale state shows both short SHAs" (PB-AC16)
    - "data note names the input and reason" (PB-AC18)
    - "failed generation shows the server message, Retry, the Settings link for config_error, and keeps the previous brief" (PB-AC20)
    - "controls are disabled while generating, also after remount" (PB-AC23)
    - "skeleton while generating, aria-busy" (PB-AC30)
    - "banner shows the latest completed review with cost and tokens when known" (PB-AC26)

    In `VerdictBanner.test.tsx`: "cost and tokens are hidden when unknown" (PB-AC26). `pnpm typecheck` and
    `pnpm exec biome lint` pass on the owned paths.

### Phase 4 — Server delivery and client lists   (runs: parallel: T8 ∥ T9)
- **T8 — Wiring, routes, registry, docs fallback, route and integration tests**
  - **Satisfies:** PB-AC6, PB-AC7, PB-AC12, PB-AC13, PB-AC19, PB-AC25 (integration level)
  - **Action:**
    - `infrastructure/project-docs.ts`: `NO_PROJECT_DOCS: BriefDocsSource` (returns `null` and never reads).
    - `wiring.ts`: `createBriefService(c)` with `DrizzleBriefStore(c.db)`, `c.intent`, `createBlastService(c)`
      (from `../blast/index.js`), `NO_PROJECT_DOCS`, `resolveFeatureModel(c, ws, 'risk_brief')`, `c.llm` and
      `c.github()`, mirroring `intent/wiring.ts`.
    - `routes.ts`: `GET` and `POST /pulls/:id/brief` with `schema: { params: IdParams, response: { 200: PrBriefState } }`.
      POST has `config: { rateLimit: { max: 10, timeWindow: '1 minute' } }` and passes
      `{ correlationId: req.id, logger: req.log }`.
    - `modules/index.ts`: append `import brief from './brief/routes.js';` and the `brief,` entry, and nothing else.
  - **Module:** server · **Type:** backend
  - **Skills to use:** fastify-best-practices, onion-architecture (R2, R6, R8), zod, security
  - **Owned paths:** `server/src/modules/brief/wiring.ts`, `server/src/modules/brief/routes.ts`, `server/src/modules/brief/infrastructure/project-docs.ts`, `server/src/modules/index.ts`, `server/test/brief-route.test.ts`, `server/test/brief.it.test.ts`
  - **Depends-on:** T6
  - **Risk:** medium
  - **Known gotchas:**
    - Project Context also appends to `modules/index.ts`: add the two lines and never reformat.
    - Rate limiting is off when `NODE_ENV=test` (`app.ts:109`), so build the 429 case with `NODE_ENV=development`.
    - The `openrouter` override can be `new MockLLMProvider('openai', …)`; only the object matters.
    - Fake `repoIntel` and `intent` through `ContainerOverrides`, and gate on `dockerAvailable()`.
  - **Acceptance:**
    - `cd server && pnpm exec vitest run test/brief-route.test.ts` passes: "both routes are registered and validate the id (422)".
    - `cd server && pnpm exec vitest run test/brief.it.test.ts` (Docker) passes with these tests:
      - "GET returns the stored brief with 0 LLM calls" (PB-AC6)
      - "a second POST replaces the record" (PB-AC7)
      - "200 bodies pass PrBriefState response validation" (PB-AC12)
      - "a PUT /settings risk_brief override to openrouter is used and recorded" (PB-AC13)
      - "no key → 500 config_error, nothing stored" (PB-AC19)
      - "a PR of another workspace → 404 on GET and POST" (PB-AC25)
      - "11th POST in a minute → 429 with no LLM call" (NF Rate)
    - `pnpm arch:check` and `pnpm typecheck` pass.

- **T9 — Risk areas and Review focus blocks with file:line links**
  - **Satisfies:** PB-AC3 (UI), PB-AC5 (Overview side), PB-AC24, PB-AC27, PB-AC28, PB-AC29, PB-AC31
  - **Action:**
    - `PrBriefSection/RiskAreas.tsx`: a severity icon, title and file-ref chips per risk; an expander button
      shows the explanation and severity; empty → `noRisks`.
    - `PrBriefSection/ReviewFocus.tsx`: "Review focus — read these first (N)" with rows of `file:line — reason`;
      empty → `noFocus`.
    - `PrBriefSection/FileLineLink.tsx`: when the file is among the PR files (`usePullDetail(prId)` file paths),
      it is a `next/link` to `${pathname}?tab=diff&file=<enc>&line=<n>` (a push), with the aria-label
      "Open {file} at line {line}". Otherwise it is a button that reveals "File not in this PR's diff"
      inline in an `aria-live="polite"` span.
    - `helpers.ts`: `parseFileRef("p:n-m")` → `{ file, line | null }`, plus `diffHref`.
    - Mount both blocks in the `PrBriefSection` slots, and add their keys to `brief.json`.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection/RiskAreas.tsx`, `…/PrBriefSection/ReviewFocus.tsx`, `…/PrBriefSection/FileLineLink.tsx`, `…/PrBriefSection/RiskAreas.test.tsx`, `…/PrBriefSection/ReviewFocus.test.tsx`, `…/PrBriefSection/helpers.ts`, `…/PrBriefSection/helpers.test.ts`, `…/PrBriefSection/PrBriefSection.tsx` (mount only), `client/messages/en/brief.json` (append keys)
  - **Depends-on:** T7
  - **Risk:** low
  - **Known gotchas:**
    - In jsdom `next/link` renders a plain `<a>`, and clicking it logs "Not implemented: navigation": assert
      the `href` and focus it with `.focus()` (client INSIGHTS 2026-11-29). Mock `next/navigation`
      `usePathname`.
    - Use no second `role="status"`.
    - Render model text as plain text.
  - **Acceptance:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection"` passes with these tests:
    - `ReviewFocus.test.tsx` › "an in-diff item is a link to ?tab=diff&file=…&line=… named 'Open <file> at line <n>'" (PB-AC5, PB-AC3)
    - "a blast-only file stays on Overview and shows 'File not in this PR's diff'" (PB-AC29)
    - "empty list shows 'No review focus suggested.'" (PB-AC24)
    - `RiskAreas.test.tsx` › "expanding a risk shows explanation and severity" (PB-AC27)
    - "a file ref opens the diff at its first line" (PB-AC28)
    - "empty list shows 'No notable risks flagged.'" (PB-AC24)

    The command `grep -rnE '>[[:space:]]*[A-Za-z][^<{]*<' "client/src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection" --include=*.tsx | grep -v test`
    prints nothing (no hard-coded JSX text; PB-AC31). `pnpm typecheck` passes.

### Phase 5 — Project Context documents   (runs: sequential; gated on Project Context's server tasks being committed)
- **T10 — `BriefDocsSource` adapter onto Project Context**
  - **Satisfies:** PB-AC10 (document selection on real data), PB-AC18 (document notes)
  - **Action:** In `infrastructure/project-docs.ts`, add `ProjectContextDocsSource`. It takes structural deps:
    `{ listEnabled(ws): Promise<{id, name}[]> }` over `c.agentsRepo`, plus PC's public "resolve the attached
    paths of agent A for repo R" and "contained read of a path from repo R's default-branch clone". Read
    their names from `docs/plans/project-context.md` and `server/src/modules/project-context/index.ts`
    (or PC's `Container` getter). It maps PC's statuses: `skipped_missing` → `not_found`, `unreadable` →
    `unreadable`, no clone → `no_clone`. PC unavailable or throwing → `null`. In `wiring.ts`, swap
    `NO_PROJECT_DOCS` for it. If PC's surface lacks either capability, stop and report; never import PC
    internals (R8) and never edit PC paths.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (R7, R8), security, typescript-expert
  - **Owned paths:** `server/src/modules/brief/infrastructure/project-docs.ts`, `server/src/modules/brief/wiring.ts`, `server/test/brief-docs-adapter.test.ts`
  - **Depends-on:** T8 (+ external: Project Context server tasks)
  - **Risk:** medium (external dependency)
  - **Known gotchas:** Cross-module access only through `index.ts`, `types.ts`, `ports.ts` or a `Container`
    getter (server INSIGHTS 2026-11-29/30). `container.reviewRepo`-style stores are not a public surface,
    so declare structural interfaces. Documents come from the **default-branch** clone, never the PR head.
  - **Acceptance:** `cd server && pnpm exec vitest run test/brief-docs-adapter.test.ts` passes with these tests:
    - "enabled agents with their PC-resolved paths, mapped for selectDocuments" (PB-AC10)
    - "missing, unreadable and no-clone become named skips; PC throwing → null (no documents attached)" (PB-AC18)

    `pnpm arch:check` and `pnpm typecheck` pass, and `pnpm exec vitest run test/brief.it.test.ts` still passes.

## AC coverage
| AC-ID | Priority | Verification (spec) | Tasks | Planned test / check |
|---|---|---|---|---|
| PB-AC1 | P1 | client component test + UI check | T7, T5 | `PrBriefSection.test.tsx` › "no stored brief shows Generate brief…"; `brief-mapper.test.ts` › "older shape maps to null"; UI check (main session) |
| PB-AC2 | P1 | client component test (full, no-intent, no-blast) + UI check at 900 px | T7, T9 | `PrBriefSection.test.tsx` › "generate shows the summary and the lists…"; UI check vs `overview.png` at 1280 and 900 px |
| PB-AC3 | P1 | unit test + client component test | T3, T9 (T1 schema) | `brief-validate.test.ts` › "stored risks have a title and ≥ 1 file ref…"; `ReviewFocus.test.tsx` › "an in-diff item is a link…" |
| PB-AC4 | P1 | unit test (listed cases) | T3 | `brief-validate.test.ts` › "drops invented, `..`, old-rename and past-the-cap…", "keeps blast-only refs…" |
| PB-AC5 | P1 | client component test + UI check, Back | T9, T2 | `ReviewFocus.test.tsx` › "an in-diff item is a link to ?tab=diff…"; `DiffTab.test.tsx` › "a focus target opens its collapsed docs group and a card over 200 lines… (smart / original order)"; UI check incl. Back |
| PB-AC6 | P1 | integration test (GET → 0 LLM) + UI reload | T6, T8 | `brief-service.test.ts` › "get never calls the LLM…"; `brief.it.test.ts` › "GET returns the stored brief with 0 LLM calls"; UI reload check |
| PB-AC7 | P1 | integration test + client component test | T6, T8, T7 | `brief.it.test.ts` › "a second POST replaces the record"; `brief-service.test.ts` › "generate replaces…"; `PrBriefSection.test.tsx` › "refresh replaces the shown brief" |
| PB-AC8 | P2 | integration test with mock LLM counter + capturing logger | T6 | `brief-service.test.ts` › "exactly one brief.llm line…" |
| PB-AC9 | P2 | unit tests (oversized, sentinel, shuffled) | T4, T6 | `brief-input.test.ts` › three PB-AC9 tests; `brief-service.test.ts` › "…sentinel from patch bodies is absent" |
| PB-AC10 | P2 | unit test | T4, T10 | `brief-input.test.ts` › "sections S1–S9 appear in order…"; `brief-docs-adapter.test.ts` › "enabled agents with their PC-resolved paths…" |
| PB-AC11 | P2 | unit test (`</untrusted>` payload) | T4 | `brief-input.test.ts` › "a payload with `</untrusted>`…" |
| PB-AC12 | P2 | `diff` prints nothing + 3 typechecks + route response validation | T1, T8 | T1 acceptance commands; `brief.it.test.ts` › "200 bodies pass PrBriefState response validation" |
| PB-AC13 | P2 | integration test with Settings override | T6, T8 | `brief.it.test.ts` › "a PUT /settings risk_brief override…"; `brief-service.test.ts` › "uses the risk_brief provider and model…" |
| PB-AC14 | P2 | integration test (SHA A → B; GitHub down) | T6, T5 | `brief-service.test.ts` › "refreshes head SHA and files from GitHub…"; `brief-store.it.test.ts` › "refreshPull replaces pr_files and head_sha atomically" |
| PB-AC15 | P2 | integration test on `GET /pulls/:id` | T5 | `pulls-head-sha.it.test.ts` › "GET /pulls/:id stores a new head SHA from GitHub" |
| PB-AC16 | P2 | integration test (stale) + client component test | T6, T7 | `brief-service.test.ts` › "get … reports stale…"; `PrBriefSection.test.tsx` › "stale state shows both short SHAs" |
| PB-AC17 | P2 | client component test + UI check, direct load | T2 | `DiffTab.test.tsx` › "the focus line is scrolled into view, highlighted…"; UI check vs `files-changed-focused.png` on a direct URL load |
| PB-AC18 | P2 | integration tests (8 cases) + client note test | T6, T4, T7, T10 | `brief-service.test.ts` › "still generates and names: …"; `brief-input.test.ts` › "inputs[] has one entry per kind…"; `PrBriefSection.test.tsx` › "data note names the input and reason"; `brief-docs-adapter.test.ts` › "missing, unreadable and no-clone…" |
| PB-AC19 | P2 | integration tests (no key; OpenAI and OpenRouter error styles) | T6, T8 | `brief-service.test.ts` › "no key → ConfigError…; plain Error…, ExternalServiceError… → 502"; `brief.it.test.ts` › "no key → 500 config_error" |
| PB-AC20 | P2 | client component test | T7 | `PrBriefSection.test.tsx` › "failed generation shows the server message, Retry, the Settings link…" |
| PB-AC21 | P2 | integration test | T6 | `brief-service.test.ts` › "0 known files → 422 with no LLM call" |
| PB-AC22 | P2 | unit test | T3 | `brief-validate.test.ts` › "caps at 6 risks by severity then model order…" |
| PB-AC23 | P2 | client component test | T7 | `PrBriefSection.test.tsx` › "controls are disabled while generating, also after remount" |
| PB-AC24 | P2 | client component test | T9 | `ReviewFocus.test.tsx` / `RiskAreas.test.tsx` › "empty list shows …" |
| PB-AC25 | P2 | integration test | T5, T8 | `brief-store.it.test.ts` › "…from another workspace return nothing"; `brief.it.test.ts` › "a PR of another workspace → 404 on GET and POST" |
| PB-AC26 | P3 | client component test + UI check | T7 | `PrBriefSection.test.tsx` › "banner shows the latest completed review…"; `VerdictBanner.test.tsx` › "cost and tokens are hidden when unknown"; UI check vs `banner.png` |
| PB-AC27 | P3 | client component test | T9 | `RiskAreas.test.tsx` › "expanding a risk shows explanation and severity" |
| PB-AC28 | P3 | client component test | T9 | `RiskAreas.test.tsx` › "a file ref opens the diff at its first line" |
| PB-AC29 | P3 | client component test (blast-only caller file) | T9 | `ReviewFocus.test.tsx` › "a blast-only file stays on Overview…" |
| PB-AC30 | P3 | client component test + UI check | T7 | `PrBriefSection.test.tsx` › "skeleton while generating, aria-busy" |
| PB-AC31 | P3 | grep for hard-coded strings + UI check | T7, T9 | T9 grep command prints nothing; UI labels "PR Brief", "Risk areas", "Review focus — read these first" |

Uncovered ACs: none. PB-AC10 and PB-AC18 have their document parts finished in T10. Until T10 lands, the
fallback covers the "no documents attached" case, which is tested in T6 and T8.

## Execution brief (multi-agent only)
Every parallel implementer prompt must include:
- its task block verbatim, and the Owned paths of every task running at the same time (hands off). It must
  also include the **Project Context owned paths** listed under "Affected modules" (other agents are editing
  them in this same checkout);
- **forbidden:** any git write operation — `git add`, `git commit`, `git stash` (also `stash pop`),
  `git checkout -- <file>`, `git restore`, `git reset`; `biome --write` / formatters on wide globs
  (format only owned files); lockfile edits. See root `INSIGHTS.md`, 2026-12-06: two parallel
  implementers ran `git stash` in the shared checkout and hid each other's edits;
- shared single-line touchpoints (`server/src/modules/index.ts`) take an append of the stated lines only,
  never reformatting. Do not edit either `vendor/shared/index.ts`;
- a task that must compare against HEAD runs with `isolation: "worktree"` instead of stashing;
- with PC in flight, `pnpm arch:check` / `typecheck` failures in **PC-owned paths** are reported, not fixed;
- after the parallel run, the main session checks `git stash list` and `git status` before committing, then
  stages each commit by explicit paths.

## Testing strategy
- **Server unit (no Docker):** `cd server && pnpm exec vitest run test/brief-contract.test.ts test/brief-validate.test.ts test/brief-input.test.ts test/brief-mapper.test.ts test/brief-service.test.ts test/brief-route.test.ts test/brief-docs-adapter.test.ts`,
  plus the whole unit suite once per wave: `pnpm exec vitest run --exclude '**/*.it.test.ts'`.
- **Server integration (Docker; skips without it):** `cd server && pnpm exec vitest run test/brief-store.it.test.ts test/pulls-head-sha.it.test.ts test/brief.it.test.ts`.
- **Architecture:** `cd server && pnpm arch:check` after T5, T6, T8 and T10. Expect the type-only
  `no-circular` warning from `blast/index.ts`.
- **Client:** `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/PrBriefSection" "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab" "src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner" src/components/diff-viewer`,
  then `pnpm typecheck`, then `pnpm exec biome lint <owned folders>`.
- **Contract:** the `diff` of both `brief.ts` copies; `reviewer-core` `npm run typecheck`.
- **UI checks (main session, after W4, on `./scripts/dev.sh` with `risk_brief` set to an OpenRouter model via `PUT /settings`):**
  - generate on a never-briefed PR, compared with `specs/assets/pr-brief/overview.png` at full width and at 900 px;
  - a focus click lands on the line (`files-changed-focused.png`), and Back returns to Overview;
  - reload shows the brief at once (the API log has no `brief.llm` line);
  - a new commit shows the stale hint; refresh works;
  - the GET p95 from the request log over 20 calls is ≤ 300 ms;
  - a keyboard-only pass.
- **Security:** a `security-reviewer` pass on the final server and client diff (prompt injection, path
  validation, log contents, tenancy).

## Risks & mitigations
- Project Context exposes no usable surface for documents. → T10 is gated, and the fallback keeps every
  other AC shippable. The main session coordinates the PC facade (see Feasibility). Escalate before T10;
  do not plan around it silently.
- Concurrent writers of `pr_files` (`GET /pulls/:id` is not transactional, and there is no unique
  `(pr_id, path)`), so duplicate rows are possible in a race. → The brief's refresh runs inside one
  transaction. The accepted residual risk is low for a single-user local tool. Rec: a later unique index
  through `/db-change`.
- A shared checkout with PC agents: `modules/index.ts` edits interleave, and a PC typecheck break can block
  a brief wave. → Append-only edits, and per-wave verification limited to brief paths. Cross-feature
  failures go to the main session.
- `wrapUntrusted`/`estimateTokens` live in `reviewer-core/src/prompt.ts`, which PC edits. → Import only those
  two stable names. If PC renames them, T4 fails typecheck early (W2).
- Reasoning models exceed the output budget. → `maxTokens` 4000, per INSIGHTS. The demo model is set by the
  main session.
- Out of scope / Recommendations:
  - a deterministic e2e flow for the empty state and the deep link;
  - `doc-writer` updates the API maps in `server/README.md` and `client/README.md` after both features merge,
    to avoid two writers now;
  - mirroring the classification rules a third time is avoided via `smart-diff/index.ts`.

## Red-flags check
- [x] Spec is Approved with no open markers; no AC was added, renumbered or reworded
- [x] Every task has `Satisfies`; every AC is in the coverage table; uncovered ACs are flagged
- [x] Every P1 AC has a task whose Acceptance names its test or check
- [x] Execution mode is recorded and the plan is shaped for it
- [x] Dependencies form a DAG (no cycles): T1, T2 → T3, T4, T5 → T6 → T8 → T10; T1 → T7 → T9
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths (W1 T1/T2; W2 T3/T4/T5; W3 T6/T7; W4 T8/T9); the execution brief is present
- [x] Every Acceptance is measurable
- [x] Shared-contract changes are an explicit early task that mirrors the client copy (T1)

## Cross-model review

Date 2026-12-06. Reviewer: `openai/gpt-5.6-terra` through OpenRouter (OpenAI family; the planner is Claude Opus),
given the spec and this plan only. Verdict: approve with changes; 40.9 s, 28 069 prompt + 3 778 completion tokens,
$0.12. All findings accepted; the amendments below are part of the task text for the named tasks.

| # | Sev. | Task / AC | Finding | Outcome |
|---|---|---|---|---|
| 1 | high | T4, T6 / PB-AC4 | Focus lines were validated against all hunk ranges while only the first 15 per file reach the model. | Accepted. One deterministic capped range set per file (the first 15 new-side ranges in diff order) is computed once and used for both the prompt section and focus validation. Test: a line in range 16 is dropped. |
| 2 | high | T5, T6 / PB-AC14 | The refresh could store the new SHA with the old file list. | Accepted with a clarification: `GitHubClient.getPullRequest` already returns `files[]` with patches (the intent service uses it), so one call yields detail and files. The refresh persists head SHA + title/body + files in one store call before blast or inputs are read. Test: prompt ranges and the stored record use the new SHA's files. |
| 3 | high | T10 / PB-AC10, PB-AC18 | Attached documents were an optional gate with a permanent fallback. | Accepted. Project Context exposes a public facade in `server/src/modules/project-context/index.ts` (resolve an agent's document paths for a repo, contained read of one document) as part of its run-time task; T10 depends on it and is required for done. The "no documents attached" fallback remains only for agents with no attachments or a missing clone. |
| 4 | medium | T7 / PB-AC26 | "Newest review with a verdict" is not "most recent completed review". | Accepted. Review rows are written only when a run completes; pick the newest review row by `created_at` across agents, then render its verdict. Test with an older verdict-bearing review and a newer completed one. |
| 5 | medium | T9 / PB-AC3 | Client tests did not assert risk title + file and focus `file:line` + reason. | Accepted. T9 adds a component test with several risks and focus items asserting each rendered title, file reference, `file:line` and reason. |
| 6 | medium | T8 / PB-AC19, PB-AC21 | HTTP-level failure mapping was untested. | Accepted. T8 adds route tests: provider plain `Error` and `ExternalServiceError` → 502 with the previous record unchanged, zero known files → 422 with no model request. Timeout and invalid-after-reask stay service-level tests (same error path). |
| 7 | medium | D3 | The review section was a placeholder. | Resolved by this section, before the first code commit. |

Spec wording, clarified here without changing the spec: "one model request" means one logical generation (one
structured completion call from the service); its optional schema re-ask is a second provider request and is
counted separately in the `brief.llm calls=1 reasks=<0|1>` line. The 15 ranges kept per file are the first 15 in
diff order.
