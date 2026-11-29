---
name: react-frontend-architecture
description: "React and Next.js App Router frontend architecture: where a new file, component, hook, query, mutation, constant, helper or type belongs; feature vs shared code, colocation and when to promote; when to split a component and what its folder holds; file naming (PascalCase, no index.ts or barrel files); TanStack Query queryOptions/mutationOptions factories with thin hooks; 'use client' and server-only module boundaries; constants, enums, env and type placement. Use whenever creating, moving, splitting or refactoring React or Next.js code (client/src or any React app), deciding where code should live, or reviewing a frontend diff or PR for structure, layering or boundary problems, even if the request never says \"architecture\". Hooks, effects, memoization and performance are covered by react-best-practices; Next.js special files and RSC rules by next-best-practices."
---

# React Frontend Architecture

This skill decides **where frontend code lives and how it is split**. It owns placement, boundaries, file
anatomy, naming and the data-layer shape. Other skills own the rest:

- Hooks rules, effects, memoization, derived state, keys, a11y, performance → `react-best-practices`
- Next.js special files, RSC/serialization rules, metadata, images, fonts → `next-best-practices`
- How to write tests → `react-testing-library` (this skill only says where test files go)

**Writing code:** before creating or moving a file, walk through "Where does this code go?" below.
**Reviewing code:** use the checklist and severity guide at the end, and cite rule IDs.

Rules marked *(convention)* are this team's choices. When reviewing a repository that consistently follows a
different convention (kebab-case files, barrels), judge it by its own convention and skip ours. The other
rules are principles and apply everywhere.

## Core rules

Each rule has a reason. Apply the reason when a case doesn't fit the wording.

**STR-1. Dependencies point one way: shared → feature/route → page.** Shared code (`src/components`,
`src/lib`, `src/vendor`) never imports from `src/app`. A route never imports another route's `_components`;
when a second route needs something, promote it. Nested routes share through their common parent:
a child route may import its parent's `_components` and helpers (`pulls/[number]/` uses
`pulls/helpers.ts`), but a parent never imports from a child and siblings never import each other.
Unrelated routes share through `src/`.
*Why:* one-way flow keeps features deletable and prevents import cycles. `warning`

**STR-2. Colocate first, promote on the second consumer.** Code starts next to the only thing that uses it
(same file, then the component folder, then the route). Move it up one level only when a second consumer
appears, and into shared only if it carries no route-specific knowledge. *Why:* premature sharing creates
the wrong abstraction and couples features; duplication is cheaper to undo. `suggestion`

**STR-3. No barrel files: no `index.ts`, no `export *`. Import the file itself.** *(convention)* *Why:*
barrels hide where code lives, cause import cycles and bundle bloat, and mixing client and server modules in
one barrel breaks the RSC boundary. Next.js special files are the only framework-required entry points.
`warning`

**CMP-1. Split a component for a concrete reason, never for size alone.** Reasons: it mixes
responsibilities, holds state unrelated to its job, renders mutually exclusive states in tangled JSX, part of
it is reused, or you have to scroll to understand it. Over ~200 lines or more than 5–7 props is a *signal to
look for one of those reasons*, not a reason by itself. *Why:* splits without a reason add indirection and
prop drilling. `suggestion`

**CMP-2. Start with one file; make a folder only when the component gets satellites.** *(convention)*
`FileCard.tsx` first. When it gains a test, a private sub-component, or helpers/constants/styles worth a file,
it becomes `FileCard/FileCard.tsx` with those files next to it. A satellite file exists only when it has
content. `suggestion`

**CMP-3. A component file exports only components.** Exported constants, helpers and types go in sibling
modules (`constants.ts`, `helpers.ts`, `types.ts`). Never define a component inside another component.
*Why:* Fast Refresh keeps state only for component-only modules, and a component defined inside another one
remounts on every render. `warning`

**DATA-1. Components never fetch.** No `fetch`, API client or `useQuery({ queryKey, queryFn })` literal
inside a component. Components call a data hook. *Why:* one data path keeps caching, errors and keys
consistent and testable. `warning`

**DATA-2. Every query is `queryOptions()` in an entity factory; every mutation is `mutationOptions()`.
Query keys come only from the factory.** *(convention, after TkDodo's Query Options API)* Never type a key
array by hand at a call site, not even for `invalidateQueries`. *Why:* key and fetcher stay together, keys
are typed (`getQueryData` knows the data type), and prefix invalidation works. `warning`

**DATA-3. Hooks are thin, non-configurable and one per file.** *(convention)* `useGetAgent.ts` exports
`useGetAgent`, which returns `useQuery(agentQueries.detail(agentId))`. It takes only query parameters, no
pass-through options. A component that needs a variant (a `select`, a different shape) gets another named
hook built on the same options. *Why:* "the best abstractions are not configurable" (TkDodo); configurable
hooks break typing and hide what is cached. `warning`

**DATA-4. Give each piece of state one home.** Server data → TanStack Query. Shareable view state (filters,
tab, page) → URL. Local UI → `useState` in the component. Rare cross-tree client state → Context. Never copy
query data into `useState` or a store. *Why:* duplicated state drifts and opts out of background updates.
`warning`

**NXT-1. Keep the client boundary low and clean.** `page.tsx`/`layout.tsx` are thin server composition
roots: read params, optionally prefetch, render one view. Put `'use client'` at the entry of the interactive
subtree, never on a page. Never put `'use client'` on a module that exports non-component values (query
factories, constants, helpers). *Why:* a Server Component that imports a non-component value from a
`'use client'` module throws at runtime. `critical` when a server module imports from it, otherwise `warning`

**NXT-2. Server-only code says so.** A module that holds secrets or uses server-only APIs starts with
`import 'server-only'`. *Why:* a client import then fails the build instead of shipping the secret. `critical`

**NAME-1. Name files after their main export.** *(convention)* Components, and their folders and files, are
PascalCase (`FileCard/FileCard.tsx`). Every other module is camelCase (`useGetAgent.ts`,
`agentQueries.ts`, `githubUrls.ts`). No kebab-case. Next.js special files (`page.tsx`) and route folders
follow the framework and the URL. Leaf files inside a component folder may use generic names (`helpers.ts`,
`constants.ts`, `styles.ts`) because the folder names the domain; shared modules never do (no `utils.ts`).
`suggestion`

**CNS-1. Constants and types are typed from their source of truth.** Use `as const` objects plus a derived
union instead of `enum`. Check lookup tables with `satisfies Record<Union, V>`, not `Record<string, V>`.
Name magic numbers. API data types come from the shared contracts via `import type`. Read
`references/constants-types-config.md` for details. `suggestion`

## Where does this code go?

Paths are this repo's (`client/src`). In another repository, map each answer to its equivalent folder.

```
Route entry (page, layout, loading, error)?      → src/app/<route>/<special file>, kept thin
Component used by one route?                     → src/app/<route>/_components/Name.tsx
                                                   (Name/ folder once it has satellites, CMP-2)
Component used by nested routes?                 → src/app/<common parent>/_components/
Component used by unrelated routes?
  ├─ generic UI, no domain knowledge             → reuse src/vendor/ui (@devdigest/ui) first;
  │                                                 add a primitive there only if none fits
  └─ domain component                            → src/components/Name/
Server data?
  ├─ query or mutation definition                → src/lib/queries/<entity>Queries.ts
  │                                                 src/lib/queries/<entity>Mutations.ts
  └─ what components call                        → src/lib/hooks/use<Verb><Thing>.ts
Pure function (no React, no I/O)?
  ├─ private to one component file, small        → top of that file, above the component
  ├─ used by one component                       → helpers.ts in its folder
  ├─ used by one route                           → helpers.ts at the route level
  ├─ used by nested routes (pulls/, pulls/[n]/)  → helpers.ts at their common parent route
  └─ used by unrelated routes                    → src/lib/<domain>.ts (named by domain)
Constant?                                        → same ladder as pure functions, in constants.ts
Type?
  ├─ component props                             → in the component file (type NameProps)
  ├─ API data                                    → import type from @devdigest/shared
  └─ shared app type                             → next to the code that owns it
Env or config value?                             → one env module, the only reader of process.env
UI text?                                         → messages/en/<namespace>.json via useTranslations
Styles?                                          → styles.ts (CSSProperties with CSS vars)
Test?                                            → next to the file: Name.test.tsx, helpers.test.ts
```

## Component anatomy

```
FileCard.tsx                  ← start here (one file, may hold small private sub-components)

FileCard/                     ← once it has satellites
  FileCard.tsx                exported component (components only, CMP-3)
  FileCard.test.tsx
  CommentBadge.tsx            private sub-component, sibling file
  constants.ts  helpers.ts  styles.ts  helpers.test.ts   ← only the ones with content
```

Import it as `import { FileCard } from "./_components/FileCard/FileCard"`. Named exports everywhere; a
default export only where the framework requires one (Next.js special files, `React.lazy`).

Order inside a component file: `'use client'` (only at a client-subtree entry) → imports (external, `@/`,
relative) → `type NameProps` → private module-level constants and pure helpers → the exported component →
private sub-components at top level. Composition patterns (children and slots, variant components instead of
boolean modes, compound components) are in `references/components.md`.

## Data layer in one example

```ts
// src/lib/queries/agentQueries.ts — no 'use client': server prefetch can import it too
export const agentQueries = {
  all: () => ["agents"] as const,
  lists: () => [...agentQueries.all(), "list"] as const,
  list: () =>
    queryOptions({
      queryKey: agentQueries.lists(),
      queryFn: () => api.get<Agent[]>("/agents"),
    }),
  details: () => [...agentQueries.all(), "detail"] as const,
  detail: (agentId: string) =>
    queryOptions({
      queryKey: [...agentQueries.details(), agentId] as const,
      queryFn: () => api.get<Agent>(`/agents/${agentId}`),
    }),
};

// src/lib/queries/agentMutations.ts
export const agentMutations = {
  update: () =>
    mutationOptions({
      mutationFn: (input: { agentId: string; patch: AgentPatch }) =>
        api.patch<Agent>(`/agents/${input.agentId}`, input.patch),
      // cache logic lives here; context.client is the QueryClient (TanStack Query 5.108+)
      onSuccess: (_data, _vars, _onMutateResult, context) =>
        context.client.invalidateQueries({ queryKey: agentQueries.all() }),
    }),
};

// src/lib/hooks/useGetAgent.ts
export const useGetAgent = (agentId: string) => useQuery(agentQueries.detail(agentId));

// src/lib/hooks/useUpdateAgent.ts
export const useUpdateAgent = () => useMutation(agentMutations.update());

// In a component: UI reactions (toast, navigate) go in the mutate() callbacks at the call site.
updateAgent.mutate({ agentId, patch }, { onSuccess: () => toast(t("saved")) });
```

Runtime validation of responses with Zod is not used yet: response types come from `@devdigest/shared` via
`import type` (a value import currently breaks `next dev`; tracked as a separate task). The full layering
(pure domain functions, the API client, errors, server prefetch) is in `references/data-layer.md`.

## Reviewing a diff

Go through the changed files and check:

- [ ] New imports respect STR-1: nothing in shared imports `app/`; no route imports a sibling's or a child route's `_components` (a child importing its parent's is fine).
- [ ] No new `index.ts`, `export *` or re-export-only file (STR-3).
- [ ] New or moved code sits where the decision tree puts it; nothing promoted to shared with one consumer (STR-2).
- [ ] Components: no fetching (DATA-1); component files export only components (CMP-3); splits have a reason (CMP-1).
- [ ] Queries and mutations: built with `queryOptions`/`mutationOptions` in an entity factory; no hand-typed keys anywhere; hooks thin and one per file (DATA-2, DATA-3).
- [ ] No server data copied into `useState`; filters that should survive reload live in the URL (DATA-4).
- [ ] `'use client'` only at interactive leaves and never on a module exporting non-component values; secrets behind `server-only` (NXT-1, NXT-2).
- [ ] Names follow NAME-1; constants and types follow CNS-1.

**Severity.** Structure problems are usually `warning`. Use `critical` only when the problem breaks the
runtime, the build or security (NXT-1 server import of a `'use client'` value, NXT-2). Use `suggestion` for
naming, size signals and placement nits. In each finding, give the rule ID, what to move or change, and the
rule's reason in one clause.

**Legacy code in this repo.** Some existing code predates these rules: pages marked `'use client'`,
kebab-case folders in `src/components`, per-component `index.ts` files, multi-hook
`src/lib/hooks/<domain>.ts` files with inline query keys, and six-file component folders. Don't report
legacy code that the diff doesn't touch. New code
follows the rules even next to legacy code. Renames and migrations are separate tasks, not part of a feature
change. Details are in `references/devdigest-client.md`.

## Reference files

Read a reference only when the situation in the right column applies. Don't preload them.

| File | Read when |
|---|---|
| `references/folder-structure.md` | Deciding where a new feature or folder goes, promoting code to shared, or judging a repo's overall structure |
| `references/components.md` | Splitting a component, choosing a composition pattern, designing props, or naming handlers and props |
| `references/data-layer.md` | Writing or reviewing queries, mutations, hooks, the API client, error handling, state placement or server prefetch |
| `references/constants-types-config.md` | Placing constants, enums, lookup tables, types, env/config or helpers (utils vs lib) |
| `references/nextjs-app-router.md` | Working with `src/app`: what goes inside it, `'use client'`, `server-only`, Server Actions, Route Handlers, Next 16 changes |
| `references/enforcement.md` | Setting up or reviewing lint/CI rules for these conventions (Biome is planned; no linter yet) |
| `references/devdigest-client.md` | Working in this repo's `client/`: concrete paths, styling and i18n conventions, the legacy list, open tasks |
