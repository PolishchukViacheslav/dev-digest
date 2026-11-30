# Constants, types, config and helpers

Read when placing constants, enums, lookup tables, types, env/config or helpers.

## Contents
- Constants
- Enums and unions
- Lookup tables
- Types
- Env and config
- Helpers, utils and lib
- Non-code assets
- Sources

## Constants

Placement follows the promotion ladder: private and small → module level in the same file; used by the
component's other files → `constants.ts` in its folder; used by a route → route-level `constants.ts`; used
by two or more routes → `src/lib/<domain>.ts` or a config module.

- `CONSTANT_CASE` only for module-level values that never change (`MAX_VISIBLE_FINDINGS`). Values created
  per call are `camelCase`. Keys inside an exported object stay `camelCase`.
- Name every magic number (threshold, limit, timeout, debounce) and put the unit in the name:
  `HOVER_INTENT_DELAY_MS = 150`.
- A component file doesn't export constants (Fast Refresh, SKILL.md CMP-3); exported constants live in
  `constants.ts`.

## Enums and unions

No `enum` in new code, and never `const enum`.

```ts
export const RUN_STATUS = ["queued", "running", "done", "failed"] as const;
export type RunStatus = (typeof RUN_STATUS)[number];
```

When the values come from a contract, derive from it rather than restating: import the contract's values
(`Severity.options` from the Zod enum) or, for a subset, check a local literal against its type with
`satisfies readonly Severity[]`. Enums aren't
erasable syntax (TS 5.8 `erasableSyntaxOnly`), and unions are simpler to narrow and serialize.

## Lookup tables

```ts
// ✗ a typo or a missing key compiles fine
export const SEV_COLOR: Record<string, string> = { CRITICAL: "var(--red)", WARNNG: "var(--amber)" };
// ✓ typos and missing keys fail the typecheck; literal types are kept
export const SEV_COLOR = {
  CRITICAL: "var(--red)",
  WARNING: "var(--amber)",
  SUGGESTION: "var(--blue)",
} as const satisfies Record<Severity, string>;
```

## Types

- Props types live in the component file (`type FileCardProps`).
- API data types come from the shared contracts (`@devdigest/shared`) via `import type`. Don't redeclare a
  contract type by hand: copies drift.
- Derive instead of writing: `z.infer` for schema-backed data, Next's generated `PageProps<'/route'>` for
  pages, `ComponentProps<typeof X>` for wrappers.
- A type used by one module stays in it. Shared app types live next to the code that owns them, not in a
  growing global `types/` folder.
- Use `import type` for type-only imports.

## Env and config

- One env module is the only reader of `process.env`. It validates with Zod, splits server and client
  values, and references `NEXT_PUBLIC_*` variables statically (Next.js inlines them at build time).
- Modules that hold secrets add `import 'server-only'`.
- Feature flags and route constants live in a config module, not scattered as string literals.
- In this client the API base URL is read in two places today (`next.config.mjs` and `src/lib/api.ts`);
  consolidating it is a separate task. Don't add a third reader.

## Helpers, utils and lib

The words mean different things in different guides, so the name matters less than a written meaning:

- **Leaf helpers**: `helpers.ts` inside a component or route folder, project-specific, pure.
- **Shared domain modules**: `src/lib/<domain>.ts`, named by what they do (`format.ts`, `githubUrls.ts`,
  `modelLabel.ts`). Never `utils.ts`, `helpers.ts`, `common.ts` or `misc.ts` at the shared level: those
  become junk drawers.
- **Library wrappers and app wiring** (the API client, providers, theme): also `src/lib`, one concern per
  file.

Helpers called during render must be pure: no I/O, no hidden `Date.now()` or `Math.random()` (pass them
in), no React imports. Anything that fetches belongs in the data layer. Put the test next to the module
(`format.ts` + `format.test.ts`).

## Non-code assets

- UI strings: `messages/en/<namespace>.json`, read with `useTranslations`. No hard-coded UI text.
- Design tokens: CSS variables. TS styles reference them (`var(--border)`); never copy raw hex values into
  TS constants.
- Test fixtures and mocks: `src/test/` (or a `mocks/` folder), never inside production component folders.

## Sources

- [Enums: objects vs enums](https://www.typescriptlang.org/docs/handbook/enums.html#objects-vs-enums) — TypeScript handbook
- [erasableSyntaxOnly](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly) — TypeScript
- [Why I don't like enums](https://www.totaltypescript.com/why-i-dont-like-typescript-enums) — Matt Pocock
- [satisfies operator](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html) — TypeScript 4.9
- [Google TypeScript style guide](https://google.github.io/styleguide/tsguide.html) — naming, constants
- [Environment variables](https://nextjs.org/docs/app/guides/environment-variables) — Next.js
- [t3-env for Next.js](https://env.t3.gg/docs/nextjs)
- [FSD: desegmented](https://feature-sliced.design/docs/guides/issues/desegmented) — avoid generic file names
- [The dunghill anti-pattern](https://mattilehtinen.com/articles/dunghill-anti-pattern-why-utility-classes-and-modules-smell) — Matti Lehtinen
- [Components and hooks must be pure](https://react.dev/reference/rules/components-and-hooks-must-be-pure) — react.dev
