# Development Plan: Blast Radius (L04 homework)

## Overview
A reviewer sees the diff, but not what else it can break. Blast Radius reads the repo-intel index that was built at
clone/resync time and shows on the PR Overview tab: the symbols declared in the changed files, who calls them
(`file:line` linked to GitHub), and the HTTP endpoints and crons that depend on them. One deterministic route,
`GET /pulls/:id/blast` (no parsing, no LLM), feeds both the UI block and the devdigest-mcp tool `get_blast_radius`.

Context read: root/server/client CLAUDE.md; INSIGHTS (root, server, client, repo-intel); `docs/plans/l04-devdigest-mcp.md`
(AC IDs); `docs/plans/smart-diff.md` (shape); repo-intel facade/repository/pipeline; smart-diff module; client data layer,
OverviewTab; `mcp-server/src/api/client.ts`; the live API (GET only) and read-only `SELECT`s on the dev DB.

## Verified facts (brief vs. code)
| Brief assumed | Code actually does | Consequence |
|---|---|---|
| Facade applies `MAX_CALLERS_PER_SYMBOL` | `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` over ALL symbols (`repo-intel/service.ts:386`): a total cap, so a lower-ranked symbol can lose every caller | T2 makes it per symbol |
| Facade applies `BFS_DEPTH=2` | `BFS_DEPTH` is used only by `getCriticalPaths` (`service.ts:686`). Blast endpoints = facts of DIRECT caller files only. The spec's own example `reviews/helpers.ts` has 4 caller files, 0 with endpoints (DB `SELECT`) | T2 follows import edges up to `BFS_DEPTH` |
| Facade drops the declaring file | Fallback skips `r.fromPath === sym.file`; the persistent path excludes it only implicitly (`decl_file` resolved via import edges, `repository.ts:406`; a file never imports itself) | Domain re-applies the rule (P2.5 test) |
| `degraded` + `reason` | Flag off → `no_data` (never `flag_off`); a `partial` index → `degraded:false` | T2 sets `flag_off`, `index_partial`, `index_failed` |
| — | `BlastResult` has no commit sha | T2 adds `indexedSha` → still ONE facade call per request |
| A client hook may wrap resync | `useResyncRepoIntel(repoId)` exists in legacy `client/src/lib/hooks/repo-intel.ts` | T7 reuses it; no new data code for resync |
| — | `mcp-server/` exists (lab steps 2–5); `ALLOWED_ROUTES` + `resolvePull` are in place; no blast stub yet | T8 adds the tool + one allowlist entry |

## Assumptions (decided from code) and open questions
- **A1 Link sha = `indexed_sha`** (`repo_index_state.last_indexed_sha`). Caller lines are `references.line`, parsed from
  the clone at that commit. `head_sha` adds the PR's own edits, and the base branch may have moved since indexing, so
  either can be lines off; only the indexed commit makes `file:line` exact (H5). Fallback path (no index): sha unknown →
  `indexed_sha: null` → `file:line` renders as plain text, never a wrong link.
- **A2 Group key = symbol name.** The facade's `viaSymbol` is name-only; equal names in two changed files share one row,
  `file` = first declaring file.
- **A3** `downstream` lists only symbols with ≥1 caller; changed symbols without callers show in one muted "no callers"
  line. Endpoint/cron attribution is per file (index granularity), so it may over-approximate (documented in `domain.ts`).
- **A4** Test files count as callers (real references). Changed files = all persisted `pr_files` paths, deleted files
  included (removing a symbol breaks its callers). Empty `pr_files` (PR detail never opened) → facade `no_data`.
- **A5 P3 numbering** (the l04 doc lists P3 as prose): P3.1 collapsible tree · P3.2 Tree/Graph toggle (stretch) · P3.3
  Prior PRs (stretch) · P3.4 crons apart · P3.5 rank sort · P3.6 resync button · P3.7 labels in blast.json. Re-map the
  table if the homework numbers differ.
- **A6 P2.1 evidence** = one structured log line per request from the blast service (`source:'index'`, `indexed_sha`) +
  a facade test proving that the full-index path never touches `codeIndex` (the only parsing path).
- **Q1 (non-blocking):** T2 edits another module (repo-intel). If you veto it, H4 needs a PR whose changed file is
  called directly from a routes file (upstream #284 qualifies, see "Test PR"), and P2.6's "BFS depth 2" stays unmet.

## Requirements
- R1 Additive response contract `BlastRadiusResponse` (`BlastRadius` untouched), mirrored to the client (P2.2, P2.7).
- R2 Facade: per-symbol cap, import-edge reach up to `BFS_DEPTH`, honest `reason`, `indexedSha` (P2.1, P2.6, H4).
- R3 Pure mapping flat → grouped `downstream` + counts + numeric summary, unit-tested (P2.3, P2.4, P2.5, P3.5).
- R4 Onion module `blast` + `GET /pulls/:id/blast`: one facade call, schema-validated response, one log line (P2.1, P2.2, P2.4).
- R5 Client `queryOptions` factory + thin hook (client/CLAUDE.md data layer).
- R6 P1 block: summary, symbol → callers (`file:line` links) → endpoint chips, empty state, degraded badge (H1–H3, H5, H6, P2.7).
- R7 P3: collapsible rows, crons apart, rank order, Resync button, all labels in `blast.json` (P3.1, P3.4–P3.7).
- R8 MCP `get_blast_radius` over the same route (H7, P2.8) — main agent.

## Affected modules & contracts
- **server:** new `src/modules/blast/` (+1 entry in `modules/index.ts`); **cross-module edit** of the repo-intel facade
  (`service.ts`, `types.ts`, `repository.ts`) in T2. `getBlastRadius` has no other consumer (grep).
- **client:** `src/lib/queries/blastQueries.ts`, `src/lib/hooks/useGetBlastRadius.ts`, `BlastRadiusCard/` under the PR
  page `_components/`, prop threading in `OverviewTab.tsx` + `page.tsx`, `messages/en/blast.json`.
- **reviewer-core:** no code; typecheck only (compiles shared). **mcp-server:** tool + allowlist entry (T8, main agent).
- **Contracts (explicit callout: additive edit to an EXISTING file):** new exports appended after `BlastRadius` in
  `server/src/vendor/shared/contracts/brief.ts`. No existing schema changes, so `PrBrief` is unaffected. Mirror
  byte-identical to `client/src/vendor/shared/contracts/brief.ts` (`diff -r` of the shared dirs is empty today).

```ts
export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export const RankedBlastCaller = BlastCaller.extend({ rank: z.number() });
export const BlastDownstreamEntry = DownstreamImpact.extend({
  file: z.string(),                       // declaring file (A2)
  rank: z.number(),                       // max caller rank = sort key (P3.5)
  callers: z.array(RankedBlastCaller),
});
export const BlastCounts = z.object({ symbols: z.number().int(), callers: z.number().int(),
  endpoints: z.number().int(), crons: z.number().int() });
export const BlastRadiusResponse = BlastRadius.extend({
  downstream: z.array(BlastDownstreamEntry),
  counts: BlastCounts,
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
  indexed_sha: z.string().nullable(),     // A1
});
```
Every `BlastRadiusResponse` value also parses as `BlastRadius` (`.extend` only adds keys / narrows array items).

## Architecture changes
- **Facade, T2** (`server/src/modules/repo-intel/service.ts`, legacy shell taking `Container`): read the index state once;
  `full`/`partial` → persistent path (`partial` returns data with `degraded:true, reason:'index_partial'`); cap callers
  per `viaSymbol` after the rank sort; reach = caller files + importers up to `BFS_DEPTH` hops (caller file = hop 1) via
  new `RepoIntelRepository.getImportersOf` (one `file_edges` query per extra hop), then ONE `getFileFacts`;
  `factsByFile[callerFile]` = union of facts over its reach; the fallback fills `factsByFile` from the caller files it
  already reads; `indexedSha = lastIndexedSha`.
- **Server rings, T3/T4** (`server/src/modules/blast/`, smart-diff shape):
  - `domain.ts` (R1): `buildBlastRadius(result: BlastResult): BlastRadiusResponse`. `import type` from
    `../repo-intel/types.js` (public surface, R8). No limits here; they live only in the facade (P2.6).
  - `ports.ts`: `BlastPullStore.loadPull(ws, prId) → { repoId; files: string[] } | null`;
    `BlastIndex = Pick<RepoIntel, 'getBlastRadius'>`; `BlastLog { info(obj: Record<string, unknown>, msg: string): void }`.
  - `service.ts` (R3): `BlastService({ store, index })`, `getForPull(ws, prId, log?)`: load → `NotFoundError` → ONE
    `index.getBlastRadius(repoId, files)` → `buildBlastRadius` → `log?.info`.
  - `repository.ts` (R4): structural `PullFileReads { getPull; getPrFiles }` over `c.reviewRepo` (server INSIGHTS
    2026-11-29) + `ReviewRepoBlastStore`; rows never leave this file.
  - `wiring.ts`: `new BlastService({ store: new ReviewRepoBlastStore(c.reviewRepo), index: c.repoIntel })`.
  - `routes.ts` (R2): `schema: { params: IdParams, response: { 200: BlastRadiusResponse } }` → `getContext` →
    `service.getForPull(workspaceId, id, req.log)`. `serializerCompiler` (`app.ts:66`) validates the response on the way out.
- **Client:** `OverviewTab` is already the `'use client'` entry and renders `<BlastRadiusCard prId repoId repoFullName />`
  after `IntentCard`. The card calls `useGetBlastRadius(prId)` (DATA-1) and returns early for loading/error/empty/data.

```mermaid
flowchart LR
  T1[T1 contract] --> T2[T2 facade] --> T3[T3 domain] --> T4[T4 module + route] --> T8[T8 MCP tool - main agent]
  T1 --> T5[T5 query + hook] --> T6[T6 block P1] --> T7[T7 block P3]
  T4 -.-> V[V live check + insights - main agent]
  T7 -.-> V
```
After T1, a server implementer (T2→T3→T4) and a client implementer (T5→T6→T7) run in parallel with disjoint owned
paths. One task = one commit; the user commits, the titles below are suggestions.

## Phased tasks

### Phase 1 — Contract
- **T1** — `feat(shared): BlastRadiusResponse contract for GET /pulls/:id/blast`
  - **Action:** append the schemas above (+ `z.infer` types) to the server `brief.ts`; copy it byte-for-byte to the client
    (`/sync-shared` diff step). In `server/test/contracts.test.ts` add `it('BlastRadiusResponse')`: a full payload
    parses; the same payload parses with `BlastRadius`; `reason: 'weird'` is rejected; `indexed_sha: null` and
    `reason: null` are accepted.
  - **Module:** server (+ client mirror) · **Type:** backend · **Skills to use:** zod, typescript-expert, `/sync-shared`
  - **Owned paths:** `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/test/contracts.test.ts`
  - **Depends-on:** none · **Risk:** low
  - **Known gotchas:** edit the server copy first, then copy only `brief.ts`; reviewer-core typecheck needs `npm ci` there if its deps are missing.
  - **Acceptance:** `diff -r server/src/vendor/shared client/src/vendor/shared` prints nothing;
    `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts`; `cd client && pnpm typecheck`;
    `cd reviewer-core && npm run typecheck` — all pass.

### Phase 2 — Server track (one implementer, in order)
- **T2** — `fix(repo-intel): per-symbol caller cap, BFS_DEPTH endpoint reach and honest reasons in getBlastRadius`
  - **Action:**
    - `types.ts`: add `indexedSha?: string` to `BlastResult`; re-document `factsByFile` as "facts of every file
      reachable from this caller file within `BFS_DEPTH` import hops".
    - `repository.ts`: `getImportersOf(repoId, files): Promise<IndexerEdgeRow[]>` (`file_edges WHERE to_file IN files`; `[]` for empty input).
    - `service.ts`: flag off → fallback `flag_off`; no state row → fallback `no_data`; `failed`/`degraded` → fallback
      `state.degradedReason ?? 'index_failed'`; `partial` → persistent data + `degraded:true, reason:'index_partial'`;
      per-symbol cap; BFS with a visited set, `BFS_DEPTH - 1` extra hops; one `getFileFacts` over all reached files;
      fallback fills `factsByFile` via `extractEndpoints`/`extractCrons` on contents it already reads (no BFS).
    - `server/test/repo-intel-blast.test.ts` (patch `repo` as `repo-intel-facade-degraded.test.ts` does; `codeIndex`
      stub methods throw): "caps callers per symbol, not in total" (A: 25 high-rank, B: 3 → A keeps
      `MAX_CALLERS_PER_SYMBOL` imported from constants, B keeps 3) · "reaches endpoints through importers up to
      BFS_DEPTH" (helper ← service (caller) ← routes `GET /x` ← app `GET /health` (hop 3) → service facts = `['GET /x']`)
      · "full index never touches codeIndex" (P2.1) · "partial → index_partial with data" · "flag off → flag_off" ·
      "failed → index_failed" · "indexedSha = lastIndexedSha".
  - **Module:** server · **Type:** backend · **Skills to use:** onion-architecture (legacy file: R3/R4 baseline, don't widen it), drizzle-orm-patterns, typescript-expert
  - **Owned paths:** `server/src/modules/repo-intel/service.ts`, `server/src/modules/repo-intel/types.ts`, `server/src/modules/repo-intel/repository.ts`, `server/test/repo-intel-blast.test.ts`
  - **Depends-on:** T1 (track order) · **Risk:** medium
  - **Known gotchas:** `repo-intel-facade-degraded.test.ts` must stay green; `pnpm arch:check` shows a known
    `warn no-circular` (container ↔ wiring) that doesn't fail — don't restructure it (server INSIGHTS 2026-11-29);
    endpoints like ``POST /findings/:id/${action}`` come raw from the extractor, leave them.
  - **Acceptance:** `cd server && pnpm exec vitest run test/repo-intel-blast.test.ts test/repo-intel-facade-degraded.test.ts` green; `pnpm typecheck`; `pnpm arch:check` reports no new errors.
- **T3** — `feat(blast): map flat index callers into grouped BlastRadius`
  - **Action:** `domain.ts` → `buildBlastRadius(result)`:
    1. `changed_symbols` = `changedSymbols` → `{name, file, kind}`, input order kept.
    2. Drop a caller whose `file` declares its `viaSymbol` (P2.5), and callers of unknown symbols.
    3. Group by `viaSymbol`; callers → `{name: symbol, file, line, rank}`, de-dup file+line+name, sort rank desc → file → line.
    4. Per group `endpoints_affected`/`crons_affected` = sorted unique union of `factsByFile[f]` over the group's caller
       files (`[]` when absent; `impactedEndpoints` is ignored).
    5. Group `rank` = max caller rank, `file` = first declaring file; sort `downstream` rank desc → caller count desc → name.
    6. `counts`: symbols = `changed_symbols.length`; callers = Σ group callers; endpoints/crons = distinct unions over groups.
    7. `summary` = `"N changed symbols · N callers · N endpoints · N crons"` (+ `" · index incomplete (<reason>)"` when
       degraded) — a pure string, no model (P2.4).
    8. `degraded = result.degraded === true`; `reason = result.reason ?? (degraded ? 'no_data' : null)`; `indexed_sha = result.indexedSha || null`.
    9. No caller limit here (P2.6).
    - `server/test/blast-domain.test.ts`: "groups flat callers by viaSymbol keeping file/line/name" (P2.3) · "drops a
      caller inside the symbol's declaring file" (P2.5) · "attributes endpoints/crons only from the group's own caller
      files" · "keeps crons apart from endpoints" · "sorts downstream by rank, then caller count, then name" · "symbols
      without callers stay in changed_symbols only" · "counts and summary come from numbers" (exact string) · "passes
      degraded/reason/indexed_sha through; full → reason null" · "does not re-cap callers" (25 in → 25 out) · "output
      parses BlastRadius and BlastRadiusResponse" (P2.2).
  - **Module:** server · **Type:** backend · **Skills to use:** onion-architecture (R1, R8, R11), zod, typescript-expert
  - **Owned paths:** `server/src/modules/blast/domain.ts`, `server/test/blast-domain.test.ts`
  - **Depends-on:** T2 · **Risk:** low
  - **Known gotchas:** import only `zod`, `@devdigest/shared` and `import type` from `../repo-intel/types.js` — NOT
    `../repo-intel/constants.js` (R8) and NOT `../repo-intel/index.js` (re-exports the service → Container). Tests flat in `server/test/`.
  - **Acceptance:** `cd server && pnpm exec vitest run test/blast-domain.test.ts` green; `pnpm arch:check` no new errors;
    `grep -nE "MAX_CALLERS|slice\(0" server/src/modules/blast/domain.ts` prints nothing.
- **T4** — `feat(blast): GET /pulls/:id/blast over the repo-intel index`
  - **Action:** inside-out: `ports.ts` → `service.ts` → `repository.ts` → `wiring.ts` → `routes.ts` (see Architecture
    changes), then add `blast` to `src/modules/index.ts`. The service logs once:
    `log?.info({ prId, repoId, files, source: degraded ? 'fallback' : 'index', reason, indexed_sha, ...counts, ms }, 'blast: read repo-intel index')`.
    - `server/test/blast-service.test.ts` (fakes, no Docker): "PR outside the workspace → NotFoundError, index not
      called" · "calls getBlastRadius exactly once with repoId and every persisted path, deleted included" (P2.1) ·
      "response parses BlastRadius and BlastRadiusResponse" (P2.2) · "logs one line with source index + indexed_sha;
      fallback when degraded" · "store maps PullFileReads rows to paths; unknown PR → null".
    - `server/test/blast-route.test.ts`: `GET /pulls/not-a-uuid/blast` → 422 `validation_error` (registered, no DB),
      like `smart-diff-route.test.ts`.
  - **Module:** server · **Type:** backend · **Skills to use:** onion-architecture, fastify-best-practices, zod, typescript-expert, security (workspace scoping)
  - **Owned paths:** `server/src/modules/blast/{ports,service,repository,wiring,routes}.ts`, `server/src/modules/index.ts`, `server/test/blast-service.test.ts`, `server/test/blast-route.test.ts`
  - **Depends-on:** T3 · **Risk:** low
  - **Known gotchas:** `getPull` (workspace check) before `getPrFiles` (keyed by PR only); don't import
    `reviews/repository.ts` (R8) — declare a structural interface; `tsx watch` restarts the dev API on save — if the
    curl answers 404, restart `pnpm dev`.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check`
    pass; `pnpm -s exec depcruise src/modules/blast --config .dependency-cruiser.cjs --max-depth 1` finds no violations;
    `curl -s localhost:3001/pulls/f1f72932-c03e-4101-8787-7e8bb8614909/blast` returns `degraded:false`, `indexed_sha`
    `92268dc…`, downstream callers in `server/src/modules/repos/service.ts` and `"GET /repos"` in `endpoints_affected`;
    `grep -rniE "llm|openrouter|openai" server/src/modules/blast` prints nothing.

### Phase 3 — Client track (one implementer, in order; needs only T1)
- **T5** — `feat(client): blast radius query factory and hook`
  - **Action:** `blastQueries = { all: () => ['blast'], details: () => [...all(), 'detail'], detail: prId =>
    queryOptions({ queryKey: [...details(), prId], queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`) }) }`
    (no `'use client'`); `useGetBlastRadius = (prId) => useQuery(blastQueries.detail(prId))`.
  - **Module:** client · **Type:** ui · **Skills to use:** react-frontend-architecture (DATA-2, DATA-3, NXT-1), typescript-expert
  - **Owned paths:** `client/src/lib/queries/blastQueries.ts`, `client/src/lib/hooks/useGetBlastRadius.ts`
  - **Depends-on:** T1 · **Risk:** low
  - **Known gotchas:** copy the shape of `smartDiffQueries.ts` / `useGetSmartDiff.ts`; `import type` from `@devdigest/shared`.
  - **Acceptance:** `cd client && pnpm typecheck && pnpm lint` pass; `grep -rn "'blast'\|\"blast\"" client/src/lib` hits only `blastQueries.ts`.
- **T6** — `feat(client): Blast radius block on the PR Overview tab`
  - **Action:** new folder `_components/BlastRadiusCard/` with `BlastRadiusCard.tsx`, `styles.ts`, `helpers.ts`, `BlastRadiusCard.test.tsx`.
    - `helpers.ts`: `callerHref(repoFullName, sha, {file, line}) → githubBlobUrl(...) | null` (null when either input is null).
    - Card: header `SectionLabel` "Blast radius" + warning `Badge` "Index incomplete · <reason text>" when `degraded`;
      summary row `counts.symbols/callers/endpoints/crons` with the `stat.*` labels (H2); list in server order: mono
      symbol + declaring file + `callerCount`, callers as `MonoLink href=callerHref` `file:line` + caller name (plain
      text when href is null), then endpoint `Chip`s (H3); one muted line naming changed symbols without callers.
    - States: `counts.symbols === 0` → `noSymbols`; `downstream` empty → `noDownstream` with `{count: counts.symbols}`
      (H6); loading → `Skeleton`; error → `role="alert"` + retry (as in `IntentCard`).
    - `OverviewTab` gains `repoId` + `repoFullName` props; `page.tsx` passes both (it already holds them).
    - New `blast.json` keys: `title`, `loadError`, `retry`, `noSymbols`, `noCallers`, `endpoints`, `degraded.badge`,
      `reason.{flag_off,index_failed,index_partial,repo_too_large,no_data}`.
    - Tests (`renderWithProviders` + stubbed fetch): (1) "shows the summary, symbols in server order, caller links to
      the indexed commit and endpoint chips" (`href` = `https://github.com/o/r/blob/<sha>/<file>#L<line>`); (2) "shows
      the no-callers message and a degraded badge with its reason; callers without a sha are plain text"; (3) "shows an
      alert with retry when the request fails".
  - **Module:** client · **Type:** ui · **Skills to use:** react-frontend-architecture (STR-3, CMP-2, CMP-3, DATA-1), react-best-practices, next-best-practices, react-testing-library, typescript-expert
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/messages/en/blast.json`
  - **Depends-on:** T5 · **Risk:** low
  - **Known gotchas** (client INSIGHTS): no `role="status"` (taken by the toast region + FindingsTab sr-only line) —
    errors use `role="alert"`; in tests index arrays with `?.` and run `pnpm typecheck` (vitest skips types); assert link
    `href`s, don't click them (jsdom navigation); no `useEffectEvent`; no `index.ts` in the new folder, and leave
    OverviewTab's legacy `index.ts` alone.
  - **Acceptance:** `cd client && pnpm test -- BlastRadiusCard && pnpm typecheck && pnpm lint` pass; live
    `localhost:3000/repos/f9b3ae6f-f037-4e18-b066-dd416fb9a898/pulls/9` (Overview) shows the block and a caller link
    opens GitHub at that line (needs T4 running).
- **T7** — `feat(client): collapsible blast tree, crons apart and index resync`
  - **Action:**
    - Private `SymbolRow.tsx`: header `<button aria-expanded aria-controls>` (symbol, file, `callerCount`, endpoint
      count); body = callers, endpoint chips, cron chips under their own `crons` label (P3.4).
    - Open state = override map in the card: `open = override[symbol] ?? index < DEFAULT_OPEN_ROWS` (`constants.ts`, = 3) (P3.1).
    - Keep the server order, never re-sort on the client (P3.5).
    - When `degraded`, a `Button size="sm"` next to the badge calls `useResyncRepoIntel(repoId)` (existing legacy
      hook, reused as is): disabled while pending; success → `resync.started` in an `aria-live="polite"` span; error →
      toast `resync.error` (P3.6).
    - New keys: `crons`, `rowToggle` ("Callers of {symbol}"), `resync.{button,started,error}`.
    - Extend the tests: test 1 — rows after the 3rd start collapsed, a click expands one, crons sit under their label
      and not among the endpoints; test 2 — Resync POSTs `/repos/<repoId>/resync` once and shows the started note.
  - **Module:** client · **Type:** ui · **Skills to use:** react-frontend-architecture, react-best-practices (derive, don't store), react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/**`, `client/messages/en/blast.json`
  - **Depends-on:** T6 · **Risk:** low
  - **Known gotchas:** `/resync` answers 202 and runs async, so the map refreshes on the next load (no polling, out of
    scope); keyboard tests run on real timers (client INSIGHTS 2026-11-29).
  - **Acceptance:** `cd client && pnpm test -- BlastRadiusCard && pnpm typecheck && pnpm lint` pass;
    `grep -nE '>[^<>{}]*[A-Za-z]{3,}[^<>{}]*</' client/src/app/repos/\[repoId\]/pulls/\[number\]/_components/BlastRadiusCard/*.tsx`
    prints nothing — no literal UI text (P3.7).

### Phase 4 — MCP and verification (main agent)
- **T8** — owner **main agent** — `feat(mcp): get_blast_radius over GET /pulls/:id/blast`
  - **Action:** new `mcp-server/src/tools/get-blast-radius.ts`. Input flat `{ repo: "owner/name", pr: number }`,
    resolved with `resolvePull` (`core/resolve.ts`). Calls `GET /pulls/:id` (syncs `pr_files`), then
    `GET /pulls/:id/blast` — add `{ method: 'GET', pattern: ^/pulls/${ID}/blast$ }` to `ALLOWED_ROUTES` and a `getBlast`
    method in `mcp-server/src/api/client.ts` (L4). `structuredContent` (compact, same data as the block → H7):
    `{ summary, counts, degraded, reason, indexed_sha, downstream: [{ symbol, file, callers: ["file:line name"],
    endpoints, crons }], no_callers: [names] }` without `rank`. Declares an `outputSchema`; annotations `readOnlyHint: true`.
    Unknown repo/PR → `isError` with a next-step hint (L5). `degraded` is NOT an error: return `reason` + a hint to press
    Resync in DevDigest.
  - **Module:** mcp-server · **Type:** backend · **Skills to use:** zod, typescript-expert, security
  - **Owned paths:** `mcp-server/src/tools/get-blast-radius.ts`, `mcp-server/src/api/client.ts`, `mcp-server/src/server.ts` (registration), `mcp-server/test/blast.test.ts`
  - **Depends-on:** T4 · **Risk:** low
  - **Known gotchas:** `pr_files` stays empty until `GET /pulls/:id` runs (server INSIGHTS 2026-11-30).
  - **Acceptance:** the unit test (fake HTTP client) passes: it calls only allowlisted routes, the output parses
    `outputSchema`, and it has no `rank`; an Inspector `tools/call get_blast_radius` on PR #9 returns `counts` equal to
    `curl -s localhost:3001/pulls/f1f72932-c03e-4101-8787-7e8bb8614909/blast`.
- **V** — live check (no commit), then `engineering-insights` (l04 step 16): the PR #9 page covers H1–H5; seeded acme
  #482 (`/repos/1dfcfcc6-65b7-48e7-b593-c33edcfa35e8/pulls/482`) shows `degraded:true, reason:no_data`, the badge and
  Resync (H6); the API log shows `blast: read repo-intel index` with `source:"index"` (P2.1).

## Test PR for H4
| Use | PR | Why it qualifies (index at `92268dc`, read-only SELECT) |
|---|---|---|
| **Primary** | PolishchukViacheslav/dev-digest **#9** "refactor(repos): archive repos…" — repo `f9b3ae6f-…`, prId `f1f72932-c03e-4101-8787-7e8bb8614909`, 3 files, already synced, index `full` | Changes exported helpers in `server/src/modules/repos/helpers.ts` (`parseRepoUrl`, `canonicalCloneUrl`, `isValidRepoRef`, `toRepoDto`). Callers: `repos/service.ts` `runCloneJob` :53/:56, `add` :92/:96/:106, `refresh` :122, + `test/repos-url.test.ts`. Hop 2: `repos/routes.ts` imports service.ts → `POST /repos`, `GET /repos`, `POST /repos/:id/refresh`, `DELETE /repos/:id`. Needs T2's reach. |
| Depth-1 fallback (works without T2) | upstream ai-agentic-engineering-neo/dev-digest **#284**, prId `2992d47c-4aa0-4d90-a5d9-fd0fd0dbc77d` (36 files) | Changes `reviews/service.ts`, which `reviews/routes.ts` (8 endpoints) and `app.ts` call directly |
| Spec's example (optional) | a 1-line PR on `server/src/modules/reviews/helpers.ts` (you create it; open its page once to sync files) | Callers `findings.ts` :25/:29, `service.ts` :172, `run-executor.ts` :184, `reviews-helpers.test.ts`; hop 2 → `reviews/routes.ts` endpoints |
| Degraded (H6) | seeded acme/payments-api #482, prId `9f37e6d7-6821-4e85-820a-e361751639c4` | No index, no clone → `no_data` |

The index is from 2026-11-22. Links pin `92268dc`, so H5 holds without a resync. After pressing Resync (P3.6),
`indexed_sha` moves forward — re-check one link then.

## Acceptance traceability
| AC | Tasks | Evidence |
|---|---|---|
| H1 | T6 | card test 1; live PR #9 Overview |
| H2 | T3, T6 | domain "counts" test; card test 1 |
| H3 | T3, T6 | domain grouping test; card test 1 |
| H4 | T2, T4, V | live curl/page on PR #9: ≥2 callers, ≥1 endpoint |
| H5 | T2 (`indexedSha`), T6 | card `href` assertion; live click opens the exact line |
| H6 | T6 (+T7 Resync) | card test 2; live PR #482 |
| H7 | T4, T8 | MCP unit test; Inspector `counts` = curl `counts` |
| H8, P2.9 | user | PR description + demo |
| P2.1 | T2, T4, V | "full index never touches codeIndex"; "exactly once" service test; API log line |
| P2.2 | T1, T3, T4 | contracts test; domain + service parse tests; route `response` schema |
| P2.3 | T3 | grouping tests |
| P2.4 | T3, T4 | deps hold no LLM port; `grep -rniE "llm\|openai\|openrouter" server/src/modules/blast` empty |
| P2.5 | T3 | "drops a caller inside the symbol's declaring file" |
| P2.6 | T2, T3 | per-symbol cap test imports the constant; "does not re-cap"; no limit in the client (T7 grep) |
| P2.7 | T1, T3, T6 | contract fields; card degraded badge test |
| P2.8 | T8 | MCP test + Inspector (`readOnlyHint`, `outputSchema`, error hint) |
| P3.1 / P3.4 / P3.6 | T7 | collapse test / crons-label test / Resync POST test |
| P3.5 | T3, T7 | domain sort test; card keeps the server order |
| P3.7 | T6, T7 | literal-text grep |
| P3.2, P3.3 | — | stretch, no task |

## Testing strategy
- server: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm arch:check` —
  domain → pure unit tests; service → fakes; facade → patched repo; route → 422 smoke (R11).
- client: `cd client && pnpm typecheck && pnpm test && pnpm lint` (RTL with stubbed fetch).
- reviewer-core (T1): `cd reviewer-core && npm run typecheck`; contract sync: `diff -r server/src/vendor/shared client/src/vendor/shared`.
- No `*.it.test.ts` and no e2e flow: the l04 plan doesn't require them; facade reads are unit-tested with a patched repo.

## Risks & mitigations
- Cross-module edit to the repo-intel facade (T2) → own commit, unit-tested, no other `getBlastRadius` consumer. If
  vetoed, keep T3–T7 and demo with #284 (Q1).
- File-level attribution over-approximates (e.g. `app.ts` imports `reviews/service.ts` → `GET /health`) → documented in
  `domain.ts`; the wording is "may affect".
- Hub symbols (`getContext`: 8 caller files, 7 with endpoints) → long chip rows → per-symbol cap, collapsed rows after
  the 3rd, chips wrap.
- Stale index: files added after `92268dc` have no symbols, so they get an empty map with no degraded badge (the index is
  `full`) → Resync fixes it; a later "stale index" reason is out of scope.
- `pr_files` stays empty until `GET /pulls/:id` runs → the UI page already calls it; T8 calls it first.
- Out-of-scope discoveries: legacy `hooks/repo-intel.ts` uses hand-typed keys; a Tree/Graph view needs `vendor/ui` work (stretch).

## Red-flags check
- [x] Every requirement maps to a task (R1 T1 · R2 T2 · R3 T3 · R4 T4 · R5 T5 · R6 T6 · R7 T7 · R8 T8)
- [x] Dependencies form a DAG (T1→T2→T3→T4→T8; T1→T5→T6→T7)
- [x] Concurrent tasks have non-overlapping Owned paths (server ∩ client = ∅; T6/T7 sequential; T8 only mcp-server/)
- [x] Every Acceptance is measurable (named tests, commands, curl fields)
- [x] The shared contract edit is additive and called out explicitly (brief.ts, mirrored)
