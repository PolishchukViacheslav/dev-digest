# DevDigest client specifics

Read when working in this repo's `client/` (Next.js 15, React 19, TanStack Query 5, next-intl 3, Zod 3).
Commands and gotchas are in `client/CLAUDE.md`; lessons learned in `client/INSIGHTS.md`.

## Where things go

| What | Where |
|---|---|
| Route entry | `src/app/**/page.tsx`, thin |
| Route-only components | `src/app/<route>/_components/Name.tsx` or `Name/` |
| Route-level helpers, constants, styles | `src/app/<route>/helpers.ts`, `constants.ts`, `styles.ts` |
| Shared domain components | `src/components/Name/` |
| UI primitives | `src/vendor/ui` (`@devdigest/ui`); reuse before writing new ones |
| Query and mutation factories | `src/lib/queries/<entity>Queries.ts`, `<entity>Mutations.ts` |
| Data hooks | `src/lib/hooks/use<Verb><Thing>.ts`, one per file |
| API client | `src/lib/api.ts` (normalizes failures into `ApiError`) |
| Shared domain helpers | `src/lib/<domain>.ts` (`format.ts`, `githubUrls.ts`) |
| App wiring | `src/lib/providers.tsx`, `theme.tsx`, `toast.tsx`, `repo-context.tsx` |
| Contracts (types) | `@devdigest/shared` → `src/vendor/shared`, a manual copy of `server/src/vendor/shared` |
| UI strings | `messages/en/<namespace>.json` via `useTranslations` |
| Test setup | `src/test/` |

## Conventions specific to this client

- **Styles** are `CSSProperties` objects in `styles.ts` that use CSS variables (`var(--border)`). Tailwind 4
  is installed but app code barely uses utility classes; follow the `styles.ts` pattern.
- **UI text** only through `useTranslations` and `messages/en/*.json`.
- **Shared contracts are type-only.** Import from `@devdigest/shared` with `import type`. A value import
  breaks `next dev` today: Next's webpack can't resolve the package's `./contracts/*.js` specifiers to
  `.ts`. For runtime values, keep a local literal checked with `satisfies` against the contract type.
- **Future-milestone pieces** in `src/vendor/ui` and `messages/en/` (blast, brief, ci, eval…) are not dead
  code.

## Legacy shapes (don't copy, don't flag unless touched)

These predate the skill. New code follows the rules; migrations are separate tasks.

| Legacy | Rule it breaks | When touching it |
|---|---|---|
| Route pages marked `'use client'` (data is fetched client-side through TanStack Query) | NXT-1 | New pages: a thin server `page.tsx` that renders a `'use client'` view from `_components`; don't convert old pages inside a feature change |
| Kebab-case folders in `src/components` (`app-shell/`, `diff-viewer/`, `page-shell/`, `mermaid-diagram/`, `repo-not-found/`) and `src/lib/github-urls.ts`, `model-label.ts`, `feature-models.ts`, `repo-context.tsx` | NAME-1 | Don't rename inside a feature change |
| Per-component `index.ts` files, including `export *` in `components/app-shell/index.ts` | STR-3 | New components get no `index.ts`; new imports point at the component file |
| `src/lib/hooks/<domain>.ts` files with several hooks, inline query keys and `"use client"` | DATA-2, DATA-3, NXT-1 | New queries go into a factory and a hook file; don't add more hooks to the old files |
| Hand-typed keys outside hooks (e.g. `invalidateQueries({ queryKey: ["pr-runs", prId] })` in the PR detail page) | DATA-2 | Replace with factory keys once that query has a factory |
| `FindingsPopoverCard` lives in `pulls/[number]/_components/` but the parent route's `PRFindings` imports it | STR-1 (parent imports child) | Move it to `pulls/_components/` when either file is next changed |
| Six-file component folders created by the old convention | CMP-2 | Fine to leave; don't add empty satellite files to new components |
| `Record<string, …>` lookup tables (e.g. `STATUS_META`, `SEV_COLOR`) | CNS-1 | Switch to `satisfies Record<Union, …>` when editing the table |

## Open tasks that change these rules

- **Runtime validation (separate task).** Fix the `.js` resolution with `resolve.extensionAlias`
  (`".js": [".ts", ".tsx", ".js"]`) in `client/next.config.mjs`, verified on 2026-11-29 in an isolated copy
  (dev returns 200, `next build` passes). Then delete the client INSIGHTS entry, update the "Type-only on
  purpose" comments, sync the client copy of shared, and parse responses with Zod in the factories'
  fetchers. After that, the "type-only" convention above goes away.
- **Biome (planned).** See `enforcement.md`.
- **Env module.** The API base URL is read in `next.config.mjs` and `src/lib/api.ts`; consolidate into one
  validated module.
