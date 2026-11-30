# client — @devdigest/web (Next.js 15 App Router, React 19)

## Commands (pnpm)
- `pnpm dev` (:3000, needs the API on :3001) · `pnpm typecheck` · `pnpm build`
- `pnpm lint` — Biome; every configured rule is an error and any warning fails it (`--error-on-warnings`).
  Suppress one site with `// biome-ignore lint/<group>/<rule>: <reason>`. `pnpm format` = Biome formatter
- `pnpm test` — vitest + jsdom, no API needed: fake the network with `src/test/mockApi.ts` (an unanswered
  request fails the test; `EventSource` is a fake from `src/test/fakeEventSource.ts`). A `console.error`/`warn`
  during a test fails it too (`src/test/setup.ts`)
- CI (`.github/workflows/client.yml`): shared-copy diff, typecheck, lint, test

## Where things are
- `src/app/**/page.tsx` thin server pages (await `params`, render one `'use client'` view); feature logic in
  colocated `_components/<Name>/`. Screens with the shell live in the `src/app/(app)/` route group: its
  layout renders `AppShell` once; a view sets the top-bar crumb with `usePageCrumb`. `/onboarding` has no shell
- App URLs: `src/lib/routes.ts` builders. Tab/filter/drawer state: read `useSearchParams()`, write with
  `useUpdateSearchParams` (History API; `router.replace` costs an RSC round trip per click)
- Data access: `src/lib/queries/<entity>Queries.ts` / `<entity>Mutations.ts` (keys, fetchers, cache rules) →
  `src/lib/api.ts`; components call one-hook-per-file `src/lib/hooks/use<Verb><Thing>.ts` (SSE run stream: `useRunEvents.ts`)
- App-wide providers: `src/lib/Providers.tsx` (QueryClient from `queryClient.ts` with the error-toast policy,
  theme, toasts, `RepoProvider`). Active repo: `useActiveRepo` / `useRepoNotFound` in `src/lib/repoContext.ts`
  (URL `/repos/:id` > last pick in localStorage > first repo)
- Shared components (used by ≥2 routes): `src/components/<Name>/` (AppShell, DiffViewer, …)
- Tests sit next to the code (`Name.test.tsx`, `helpers.test.ts`). Render with `renderWithProviders` from
  `src/test/utils.tsx` (the app's providers, all messages, retries off) and answer requests with
  `mockApi({ "GET /path": body })`; query by role/label, interact with `userEvent`
- `src/vendor/ui` = `@devdigest/ui` primitives · `messages/en/<namespace>.json` UI strings

## Conventions (non-default)
- Before creating, moving or splitting files, or reviewing structure: use the `react-frontend-architecture`
  skill (placement, naming, data layer, legacy shapes not to copy).
- Component: start with `Name.tsx`; make a `Name/` folder only when it gets satellites (`Name.test.tsx`,
  `constants.ts`, `helpers.ts`, `styles.ts`, sub-components). No `index.ts` or barrels: import the file itself.
- Styles = `CSSProperties` objects in `styles.ts` using CSS vars (`var(--border)`). Tailwind 4 is installed,
  but app code barely uses utility classes — follow the styles.ts pattern.
- Components never fetch. Data code: `queryOptions`/`mutationOptions` factories in
  `src/lib/queries/<entity>Queries.ts` + one thin hook per file in `src/lib/hooks/use<Verb><Thing>.ts`.
  Keys only from the factories; ids in API paths go through `apiPath` (URL-encoded).
- UI text only via `useTranslations` + `messages/en/*.json`; only the namespaces in
  `src/i18n/clientNamespaces.ts` reach the browser (a test fails when a component uses another). Dates via
  `useFormatTimestamp` / next-intl's formatter, not `toLocaleString`.
- Reuse `@devdigest/ui` primitives before writing new ones.

## Gotchas
- `src/vendor/shared` is a manual copy of `server/src/vendor/shared` and has drifted (e.g. no `openrouter`
  in `LLMProvider.id`). Edit the server copy first, then mirror here.
- PR detail route is `/repos/[repoId]/pulls/[number]` (file: `src/app/(app)/repos/[repoId]/pulls/[number]/`).
- `package.json` `"sideEffects": ["*.css"]` lets webpack drop unused re-exports of the `@devdigest/ui` barrel
  (react-markdown in every route otherwise). A module that must run just by being imported has to be listed there.
- `vendor/ui` and `messages/en/` hold future-milestone pieces (blast, brief, ci, eval…) — not dead code.

## Docs — on demand
- Route ↔ API endpoint map → `README.md` · UI kit → `src/vendor/ui/README.md`
- Design docs → `docs/` · Specs → `specs/` · Lessons → `INSIGHTS.md`
