# Data layer

Read when writing or reviewing queries, mutations, hooks, the API client, error handling, state placement or
server prefetch.

## Contents
- Layers
- Query factories (queryOptions)
- Mutations (mutationOptions)
- Hooks
- Keys and invalidation
- The API client and errors
- State homes
- Server prefetch
- Anti-patterns
- Sources

## Layers

| Layer | Holds | Lives in |
|---|---|---|
| Component | Rendering, wiring events | `_components/`, `src/components/` |
| Hook | View logic and data subscription | `src/lib/hooks/useX.ts` |
| Domain function | Pure rules: derivations, status logic, formatting decisions | `helpers.ts` or `src/lib/<domain>.ts` |
| Query/mutation factory | Keys, fetchers, cache rules | `src/lib/queries/<entity>Queries.ts`, `<entity>Mutations.ts` |
| API client | Base URL, headers, error normalization | `src/lib/api.ts` |

Authoritative business rules and authorization stay on the backend; the frontend copy of a rule is for UX.
Add a layer only when its responsibility exists. A domain function is pure TypeScript with no React import
(`getVerdictLabel`, not `useVerdictLabel`) and is unit-tested without rendering.

## Query factories (queryOptions)

One factory object per entity. Key-only levels build the hierarchy and serve invalidation; leaves are
`queryOptions()` calls. This is the pattern from TkDodo's "The Query Options API".

```ts
// src/lib/queries/reviewQueries.ts
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Review } from "@devdigest/shared";

export const reviewQueries = {
  all: () => ["reviews"] as const,
  lists: () => [...reviewQueries.all(), "list"] as const,
  byPr: (prId: string) =>
    queryOptions({
      queryKey: [...reviewQueries.lists(), prId] as const,
      queryFn: () => api.get<Review[]>(`/pulls/${prId}/reviews`),
    }),
  details: () => [...reviewQueries.all(), "detail"] as const,
  detail: (reviewId: string) =>
    queryOptions({
      queryKey: [...reviewQueries.details(), reviewId] as const,
      queryFn: () => api.get<Review>(`/reviews/${reviewId}`),
    }),
};
```

- Keys go from generic to specific so a prefix invalidates everything under it.
- The factory file has no `'use client'` and no `server-only`, so both client hooks and a server prefetch
  can import it.
- Per-query settings that are part of the query's identity (`staleTime`, `refetchInterval` for a live
  status) belong in the `queryOptions` call, not in the hook.

## Mutations (mutationOptions)

```ts
// src/lib/queries/reviewMutations.ts
import { mutationOptions } from "@tanstack/react-query";

export const reviewMutations = {
  dismissFinding: () =>
    mutationOptions({
      mutationFn: (input: { findingId: string }) => api.post(`/findings/${input.findingId}/dismiss`),
      onSuccess: (_data, _vars, _onMutateResult, context) =>
        context.client.invalidateQueries({ queryKey: reviewQueries.all() }),
    }),
};
```

- Cache logic (invalidation) lives in the options. In TanStack Query 5.108+, callbacks receive
  `context.client`, the QueryClient, so no hook is needed for it.
- UI reactions (toast, navigation, closing a dialog) go in the `mutate(vars, { onSuccess })` callbacks at the
  call site. They don't fire if the component unmounts, which is what you want for UI.
- Prefer invalidation to hand-written `setQueryData`, unless you need an optimistic update.
- Mutations take one variables object.

## Hooks

```ts
// src/lib/hooks/useGetPrReviews.ts
export const useGetPrReviews = (prId: string) => useQuery(reviewQueries.byPr(prId));

// src/lib/hooks/useDismissFinding.ts
export const useDismissFinding = () => useMutation(reviewMutations.dismissFinding());
```

- One hook per file, the file named after the hook.
- Thin and non-configurable: the hook takes query parameters only. No `options` pass-through, no generics.
- A component that needs a different shape gets its own named hook on the same options:
  `useGetPrFindingCount = (prId) => useQuery({ ...reviewQueries.byPr(prId), select: countFindings })`.
- Hooks need no `'use client'` directive; the component that calls them is already a client component.
- Why hooks at all, when TkDodo says they "won't be my first choice": this team keeps "components never
  fetch" as a single, greppable data path. His newer post accepts hooks if they are "built on top of
  queryOptions" and not configurable, which is exactly this shape.

## Keys and invalidation

- Read keys from the factory: `reviewQueries.all()`, `reviewQueries.lists()`,
  `reviewQueries.byPr(prId).queryKey`.
- `queryClient.getQueryData(reviewQueries.byPr(prId).queryKey)` is typed as `Review[] | undefined`; a
  hand-typed array loses that.
- Never write `["pr-runs", prId]` at a call site, including in pages and SSE handlers.

## The API client and errors

- One client (`src/lib/api.ts`) owns the base URL, headers and error normalization into one error class.
  Components and hooks never call `fetch` directly.
- Route errors by category above the transport: background failures to a global `QueryCache({ onError })`
  toast, fatal ones to an Error Boundary (`throwOnError`), local ones inline from the `error` field.
- Runtime validation: not used yet. Response types come from `@devdigest/shared` via `import type`.
  `api.get<T>` is a typed assertion, a known compromise until Zod parsing at the boundary lands (a separate
  task: a value import from `@devdigest/shared` currently breaks `next dev`).

## State homes

| State | Home |
|---|---|
| Server data | TanStack Query |
| Shareable view state (filters, tab, page, sort, selected id) | URL search params |
| Form drafts | The form's local state (or `useActionState` for action-driven forms) |
| Local UI (open, hover, input) | `useState` in the component |
| Cross-tree client state (theme, current repo) | Context, split per concern |
| Derived values | Computed during render, or `select` |

Never copy query data into `useState` or a store: it opts out of background updates. Seeding form defaults
from server data is the one deliberate exception. Client filters become part of the query key, so changing
a filter triggers a new query declaratively.

## Server prefetch

Not used in this client today. When it is, the server page prefetches with the same factory and the client
view owns the data:

```tsx
// app/repos/[repoId]/pulls/page.tsx (Server Component)
const qc = getQueryClient();
await qc.prefetchQuery(pullQueries.list(repoId));
return <HydrationBoundary state={dehydrate(qc)}><PullsView repoId={repoId} /></HydrationBoundary>;
```

Server Components only prefetch; they don't also render the data the client query owns.

## Anti-patterns

- `useQuery({ queryKey: [...], queryFn })` written inside a component.
- A hook with an `options` parameter forwarded to `useQuery`.
- Several hooks and their keys mixed in one `<domain>.ts` file (legacy shape in this repo).
- Inline key arrays for invalidation.
- Server data mirrored into `useState` with a syncing `useEffect`.
- A global client store holding server data.

## Sources

- [The Query Options API](https://tkdodo.eu/blog/the-query-options-api) — TkDodo, 2024 (the model for this layout)
- [Creating Query Abstractions](https://tkdodo.eu/blog/creating-query-abstractions) — TkDodo, 2026-02-23 (hooks built on queryOptions, not configurable)
- [Reliable Query Prefetching](https://tkdodo.eu/blog/reliable-query-prefetching-with-tanstack-router) — TkDodo, 2026-08-18 (one options object for loader and component)
- [Effective React Query Keys](https://tkdodo.eu/blog/effective-react-query-keys) — TkDodo
- [Mastering Mutations](https://tkdodo.eu/blog/mastering-mutations-in-react-query) — TkDodo (cache logic vs UI callbacks)
- [React Query error handling](https://tkdodo.eu/blog/react-query-error-handling) — TkDodo
- [Practical React Query](https://tkdodo.eu/blog/practical-react-query) — TkDodo (don't copy server state)
- [Query options guide](https://tanstack.com/query/latest/docs/framework/react/guides/query-options) and [Advanced SSR](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr) — TanStack
- [Modularizing React apps](https://martinfowler.com/articles/modularizing-react-apps.html) — Juntao Qiu, martinfowler.com
- [Reusing logic with custom hooks](https://react.dev/learn/reusing-logic-with-custom-hooks) — react.dev
- [Application state management](https://kentcdodds.com/blog/application-state-management-with-react) — Kent C. Dodds
