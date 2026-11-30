# DevDigest client specifics

Read when working in this repo's `client/` (Next.js 15, React 19, TanStack Query 5, next-intl 3, Zod 3).
Commands and gotchas are in `client/CLAUDE.md`; lessons learned in `client/INSIGHTS.md`.

## Where things go

| What | Where |
|---|---|
| Route entry | `src/app/**/page.tsx`: a thin server component that awaits `params` and renders a client view |
| Pages inside the app shell | `src/app/(app)/`; its `layout.tsx` renders `AppShell` once (`/onboarding` stays outside) |
| Route-only components | `src/app/<route>/_components/Name.tsx` or `Name/` (the client view is `<Name>View`) |
| Route-level helpers, constants, styles | `src/app/<route>/helpers.ts`, `constants.ts`, `styles.ts` |
| Shared domain components | `src/components/Name.tsx` or `Name/` (`AppShell/`, `DiffViewer/`, `PageContainer/`) |
| UI primitives | `src/vendor/ui` (`@devdigest/ui`); reuse before writing new ones |
| Query and mutation factories | `src/lib/queries/<entity>Queries.ts`, `<entity>Mutations.ts` |
| Data hooks | `src/lib/hooks/use<Verb><Thing>.ts`, one per file; URL state via `useUpdateSearchParams` |
| API client | `src/lib/api.ts` (`apiPath` encodes ids; failures become `ApiError`); base URL in `env.ts` |
| App URLs and search-param names | `src/lib/routes.ts` |
| Shared domain helpers | `src/lib/<domain>.ts` (`format.ts`, `githubUrls.ts`, `modelLabel.ts`) |
| App wiring | `src/lib/Providers.tsx`; each provider component next to a plain context module (`ThemeProvider.tsx` + `themeContext.ts`, `RepoProvider.tsx` + `repoContext.ts`, `ToastProvider/` + `toast.ts`) |
| Contracts | `@devdigest/shared` → `src/vendor/shared`, a manual copy of `server/src/vendor/shared` |
| UI strings | `messages/en/<namespace>.json` via `useTranslations`; keys are typed (`src/i18n/intlMessages.d.ts`); namespaces the browser needs are listed in `src/i18n/clientNamespaces.ts` |
| Test setup | `src/test/` (`renderWithProviders`, `mockApi`: fetch is mocked at the edge, an unmocked request fails the test) |

## Conventions specific to this client

- **Styles** are `CSSProperties` objects in `styles.ts` that use CSS variables (`var(--border)`). Tailwind 4
  is installed only for the design-system token layer; app code doesn't use utility classes. Inline
  `style={{…}}` only for values computed at render.
- **UI text** only through `useTranslations` and `messages/en/*.json`.
- **Shared contracts.** Types via `import type`; values (Zod enums' `.options`, `FEATURE_MODELS`) import
  directly. `next.config.mjs` maps the package's NodeNext `.js` specifiers to `.ts` (webpack
  `extensionAlias`), so value imports work in dev and build.
- **Future-milestone pieces** in `src/vendor/ui` and `messages/en/` (blast, brief, ci, eval…) are not dead
  code.

## Open tasks that change these rules

- **Runtime validation.** Parse responses with the shared Zod schemas in the factories' query functions,
  then drop the "typed assertion" note in `data-layer.md`.
- **Next 16 / next-intl 4**, `exactOptionalPropertyTypes`, a nonce-based CSP: separate decisions, tracked in
  the repo's issues.
