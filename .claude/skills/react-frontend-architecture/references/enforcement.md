# Enforcement

Read when setting up or reviewing lint/CI rules for these conventions.

The client lints with **Biome** (`client/biome.json`, `pnpm lint`, run in CI by
`.github/workflows/client.yml`). The rules below are mechanical, so Biome or the compiler checks them; a
reviewer doesn't repeat them. The ESLint names are the equivalents for a repo that uses ESLint.

## Which rules are mechanical

| Rule | Mechanical check | Biome (this repo) | ESLint equivalent |
|---|---|---|---|
| STR-1 shared code never imports `src/app` | Import zones | `noRestrictedImports` override for `src/components`, `src/lib` | `import/no-restricted-paths`, `eslint-plugin-boundaries` |
| STR-1 no cross-route `_components` imports | Import zones | — (review) | `eslint-plugin-boundaries` |
| STR-3 no barrels | No `index.ts`, no `export *` | `noBarrelFile`, `noReExportAll` | `no-restricted-syntax` |
| CMP-3 component files export only components | Fast Refresh rule | `useComponentExportOnlyModules` | `react-refresh/only-export-components` |
| DATA-2 no hand-typed query keys | TanStack plugin | — (review) | `@tanstack/query/prefer-query-options` |
| NAME-1 file naming | Filename case | `useFilenamingConvention` (PascalCase or camelCase, `strictCase: false` so `PRRow.tsx` passes) | `eslint-plugin-check-file`, `unicorn/filename-case` |
| CNS-1 `import type` | Type-only imports | `useImportType` + tsconfig `verbatimModuleSyntax` | `@typescript-eslint/consistent-type-imports` |
| CNS-1 no enums | Erasable syntax | tsconfig `erasableSyntaxOnly` | — |
| Cycles | Import cycles | `noImportCycles` | `import/no-cycle` |
| NXT-2 server-only | Build error | `import 'server-only'` (no lint needed) | — |
| Dead code | Unused files and exports | — | Knip in CI |

The vendored UI kit (`src/vendor/ui`) keeps its package entry barrels through a Biome override; that is a
package entry point, not an app barrel.

Rules that stay judgment: STR-2 (when to promote), CMP-1 (when to split), CMP-2 (when a folder), DATA-3
(hook thinness), DATA-4 (state homes), NXT-1 (where the client boundary sits). These belong in the skill
and in review, not in a linter.

## Principles

- A rule with zero exceptions belongs in a tool; a rule with judgment belongs in the skill. When a tool
  enforces a rule, the skill keeps one line naming the tool.
- If a structural lint rule fires, fix the structure. Don't disable the rule inline.
- Keep the enforced set small: preferences that block merges breed disable comments.
- Use one alias, `@/*` → `./src/*`, set in tsconfig `paths` without `baseUrl` (deprecated in TS 6), and
  mirror it in Vitest.
- Pick one of `consistent-type-imports` and `verbatimModuleSyntax`, not both.

## Sources

- [bulletproof-react: project structure (lint zones)](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md)
- [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries)
- [prefer-query-options](https://tanstack.com/query/v5/docs/eslint/prefer-query-options) — TanStack
- [eslint-plugin-react-refresh](https://github.com/ArnaudBarre/eslint-plugin-react-refresh)
- [Biome: noBarrelFile](https://biomejs.dev/linter/rules/no-barrel-file/)
- [Knip](https://knip.dev)
- [Writing a good CLAUDE.md](https://www.humanlayer.dev/blog/writing-a-good-claude-md) — "never send an LLM to do a linter's job"
