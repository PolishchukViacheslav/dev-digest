# Enforcement

Read when setting up or reviewing lint/CI rules for these conventions.

The client has **no linter today**. Biome is planned. Until it lands, the rules below are checked by
review, so the review checklist in SKILL.md covers them. When Biome is added, re-check each mapping against
Biome's current rule list; the ESLint names here are the reference point from the research, not a config to
paste.

## Which rules are mechanical

| Rule | Mechanical check | ESLint reference | Biome candidate (verify) |
|---|---|---|---|
| STR-1 one-way dependencies, no cross-route imports | Import zones | `import/no-restricted-paths`, `eslint-plugin-boundaries` | `noRestrictedImports` patterns |
| STR-3 no barrels | No `index.ts`, no `export *` | `no-restricted-syntax`, `react-refresh/only-export-components` | `noBarrelFile`, `noReExportAll` |
| CMP-3 component files export only components | Fast Refresh rule | `react-refresh/only-export-components` | — |
| DATA-2 no hand-typed query keys | TanStack plugin | `@tanstack/query/prefer-query-options` | — |
| NAME-1 file naming | Filename case | `eslint-plugin-check-file`, `unicorn/filename-case` | `useFilenamingConvention` |
| CNS-1 `import type` | Type-only imports | `@typescript-eslint/consistent-type-imports` or tsconfig `verbatimModuleSyntax` | `useImportType` |
| CNS-1 no enums | Erasable syntax | tsconfig `erasableSyntaxOnly` | — |
| Cycles | Import cycles | `import/no-cycle` | `noImportCycles` |
| NXT-2 server-only | Build error | `import 'server-only'` (no lint needed) | — |
| Dead code | Unused files and exports | Knip in CI | — |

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
