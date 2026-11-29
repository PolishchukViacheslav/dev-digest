# Next.js App Router structure

Read when working with `src/app`: what goes inside it, `'use client'`, `server-only`, Server Actions, Route
Handlers, Next 16 changes. Special-file semantics, RSC serialization rules, metadata and images are in
`next-best-practices`.

## Contents
- Layout strategy
- What belongs in app/
- Thin pages and layouts
- The client boundary
- Server-only code and data access
- Server Actions and Route Handlers
- Next 16 changes
- Sources

## Layout strategy

Next.js offers three layouts and asks only for consistency: files outside `app/`, top-level folders inside
`app/`, or split by feature/route. For a UI-only app with a separate backend, use **split by route**:
route-only code next to the route, shared code outside `app/` in `src/`. This client already uses it.

## What belongs in app/

- Special files (`page`, `layout`, `loading`, `error`, `not-found`, `template`, `default`, `route`).
- Route-private code in private folders: `_components/`, and route-level `helpers.ts`, `constants.ts`,
  `styles.ts`. Private folders opt out of routing and keep UI separate from routing.
- Nothing that another route imports (see SKILL.md STR-1).

Route groups `(name)` only scope layouts and loading UI (a site section, one layout for a subset of routes,
a `loading.tsx` for a single page). They are never component buckets.

## Thin pages and layouts

A page reads `params`/`searchParams`, optionally prefetches, and renders one view component. A layout
composes shared chrome. Keep `loading.tsx` and `error.tsx` in the segment they guard, with their visual
pieces (skeletons) next to them.

Providers are a small `'use client'` component rendered from a layout, as deep in the tree as possible.

## The client boundary

- Put `'use client'` at the entry of an interactive subtree: the view component or a leaf, never the page.
  Everything a `'use client'` module imports joins the client bundle; Server Components passed as `children`
  don't.
- A server module may import only components or serializable values from a `'use client'` module; "any
  other use case will throw". So query factories, constants and helpers never sit in a `'use client'` file.
- Compound parts crossing the boundary must be named exports, not static members (`Menu.Item` arrives as
  `undefined`).
- To use a shared component from a Server Component without editing it, wrap it in a thin client wrapper.

## Server-only code and data access

- Mark server-only modules with `import 'server-only'`; a client import then fails the build.
- With a separate backend (this repo: Fastify owns the data), Next is the UI. One typed API client, no
  database access and no secrets in Next.
- If Next ever reads a data source directly, add a `server-only` Data Access Layer that checks authorization
  and returns minimal DTOs, and make it the only reader of secrets.

## Server Actions and Route Handlers

Not used in this client today. When they appear:

- Server Actions go in a colocated `'use server'` file (`app/<route>/actions.ts`). Each action is a public
  POST endpoint: re-check auth, validate input, delegate, return minimal data. Don't fetch data with Server
  Actions; they run one at a time.
- Route Handlers (`app/api/**/route.ts`) only for public endpoints, webhooks and proxying. Server
  Components never fetch the app's own Route Handlers.

## Next 16 changes

The client is on Next 15. When upgrading:

- `middleware.ts` becomes `proxy.ts` (one per project, in `src/` next to `app/`).
- `next lint` is removed.
- Every parallel-route slot needs a `default.tsx`.
- `params`, `searchParams`, `cookies()` and `headers()` are async-only.

## Sources

- [Project structure and organization](https://nextjs.org/docs/app/getting-started/project-structure) — Next.js
- [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) — Next.js
- [Server and client boundary](https://nextjs.org/docs/app/guides/server-and-client-boundary) — Next.js
- [`'use client'`](https://react.dev/reference/rsc/use-client) — react.dev
- [Data security](https://nextjs.org/docs/app/guides/data-security) — Next.js
- [Mutating data](https://nextjs.org/docs/app/getting-started/mutating-data) and [Backend for Frontend](https://nextjs.org/docs/app/guides/backend-for-frontend) — Next.js
- [TanStack Query with Next.js](https://nextjs.org/docs/app/guides/client-side-data-fetching/tanstack-query) — Next.js
- [Next.js 16](https://nextjs.org/blog/next-16)
- [bulletproof-react nextjs-app](https://github.com/alan2207/bulletproof-react/tree/master/apps/nextjs-app) — reference layout (Next 14)
