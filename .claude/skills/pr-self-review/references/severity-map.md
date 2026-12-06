# Severity map — read by every pr-self-review reviewer and the verifier

One scale for all skills, the same as the product's `Severity` (`server/src/vendor/shared/contracts/findings.ts`):

- **CRITICAL** — the added code breaks the runtime, the build or security, or breaks a MUST layering rule.
  One CRITICAL blocks the commit, so it must be certain, on an added line, and quotable.
- **WARNING** — a real rule violation that does not break anything today. Shown, never blocks.
- **SUGGESTION** — naming, placement nits, size signals, polish.

When unsure between two levels, take the lower one. A rule may be CRITICAL only where the table says so.
Cite the rule ID exactly as written in the first column.

## react-frontend-architecture

IDs and defaults come from the skill itself.

| Rule | Default | CRITICAL only when |
|---|---|---|
| STR-1 | WARNING | never |
| STR-2 | SUGGESTION | never |
| STR-3 | WARNING | never |
| CMP-1 | SUGGESTION | never |
| CMP-2 | SUGGESTION | never |
| CMP-3 | WARNING | never |
| DATA-1 | WARNING | never |
| DATA-2 | WARNING | never |
| DATA-3 | WARNING | never |
| DATA-4 | WARNING | never |
| NXT-1 | WARNING | a server module (no `'use client'`: page, layout, loading, a server component, a query factory used by server prefetch) imports a non-component value from a `'use client'` module |
| NXT-2 | CRITICAL | always CRITICAL when a module holding secrets or server-only APIs lacks `import 'server-only'` |
| NAME-1 | SUGGESTION | never |
| CNS-1 | SUGGESTION | never |

## react-best-practices

The skill tags whole sections CRITICAL / HIGH / MEDIUM but has no rule IDs; use these section IDs.
Its CRITICAL means "bugs or maintenance nightmares", ours means "breaks now", so the default is lower.

| Rule | Skill section | Default | CRITICAL only when |
|---|---|---|---|
| RBP-component-design | Component Design | WARNING | render has a side effect that breaks behaviour (mutates props or module state, sets state during render in a loop) |
| RBP-derive-dont-store | Derive, Don't Store | WARNING | the `useState` + `useEffect` sync causes an infinite render loop |
| RBP-state-management | State Management | WARNING | never |
| RBP-hooks | Hooks | WARNING | a Rules-of-Hooks violation (hook called conditionally, in a loop or in a nested function), or a missing effect cleanup that leaks a subscription or timer on every mount |
| RBP-render-factories | Render Factories | WARNING | a component is declared inside another component's body (remounts and loses state on every render) |
| RBP-inline-creation | Inline Creation in JSX | WARNING | never |
| RBP-over-engineering | Over-Engineering | WARNING | never |
| RBP-data-fetching | Data Fetching | WARNING | never |
| RBP-styling | Styling | SUGGESTION | never |
| RBP-error-boundaries | Error Boundaries | WARNING | never |
| RBP-keys | Key Prop Patterns | WARNING | index or `Math.random()` keys on a list that is reordered, filtered or edited, so state attaches to the wrong row |
| RBP-conditional-rendering | Conditional Rendering | WARNING | never |
| RBP-accessibility | Accessibility | WARNING | never |
| RBP-performance | Performance Beyond Memoization | SUGGESTION | never |
| RBP-axios | Axios + React Patterns | WARNING | never |
| RBP-react19 | React 19 Patterns | SUGGESTION | never |

Placement, splitting, file anatomy and the data-layer shape belong to react-frontend-architecture; the
react reviewer skips them.

## next-best-practices

No severities or IDs in the skill; use these topic IDs (one per section / topic file).

| Rule | Topic file | Default | CRITICAL only when |
|---|---|---|---|
| NEXT-file-conventions | file-conventions.md | WARNING | a special file breaks its route (missing or wrong default export, a segment that cannot render) |
| NEXT-rsc-boundaries | rsc-boundaries.md | WARNING | an async client component, or non-serializable props (functions, class instances) passed from a Server to a Client Component other than Server Actions |
| NEXT-async-patterns | async-patterns.md | WARNING | never (sync `params` / `cookies()` access still runs on Next 15) |
| NEXT-runtime-selection | runtime-selection.md | SUGGESTION | never |
| NEXT-directives | directives.md | WARNING | a `'use server'` module exports a non-async value (build error) |
| NEXT-functions | functions.md | WARNING | a server-only function (`cookies`, `headers`, `draftMode`) is called from client code |
| NEXT-error-handling | error-handling.md | WARNING | `redirect()` / `notFound()` is swallowed by a try/catch, so the navigation never happens |
| NEXT-data-patterns | data-patterns.md | WARNING | never |
| NEXT-route-handlers | route-handlers.md | WARNING | a `route.ts` GET handler sits in the same segment as a `page.tsx` |
| NEXT-metadata | metadata.md | SUGGESTION | never |
| NEXT-image | image.md | SUGGESTION | never |
| NEXT-font | font.md | SUGGESTION | never |
| NEXT-bundling | bundling.md | WARNING | a server-only package is imported into client code and breaks the build |
| NEXT-scripts | scripts.md | SUGGESTION | never |
| NEXT-hydration | hydration-error.md | WARNING | render output differs between server and client on every load (`Date.now()`, `Math.random()`, `window` read during render) |
| NEXT-suspense | suspense-boundaries.md | WARNING | `useSearchParams()` without a Suspense boundary in a statically rendered route (build error) |
| NEXT-parallel-routes | parallel-routes.md | WARNING | never |
| NEXT-self-hosting | self-hosting.md | SUGGESTION | never |

## onion-architecture

IDs and MUST/SHOULD come from the skill; the skill itself maps MUST → critical. dependency-cruiser already
reports import-direction breaks of R1–R4 and R7–R10 deterministically; the onion reviewer focuses on what
it cannot see.

| Rule | Skill level | Default | CRITICAL only when |
|---|---|---|---|
| R1 | MUST | CRITICAL | always for a real break (domain imports framework, DB, adapter, I/O, `Container` or an outer ring) |
| R2 | MUST | CRITICAL | always for a real break (Drizzle, `db/*` or a repository used in `routes.ts`, logic beyond schema → context → one service call) |
| R3 | MUST | CRITICAL | always for a real break (service takes `Container`, a concrete store or adapter, imports Drizzle or Fastify) |
| R4 | MUST | CRITICAL | persistence imported outside infrastructure, or a store returns `$inferSelect` rows instead of domain/contract types |
| R5 | SHOULD | WARNING | never |
| R6 | MUST | CRITICAL | a new route without a Zod `schema`, or a job handler that does not parse its payload first (`payload as T`) |
| R7 | MUST | CRITICAL | always for a real break |
| R8 | MUST | CRITICAL | always for a real break (importing another module's internals) |
| R9 | MUST | CRITICAL | always for a real break |
| R10 | MUST | CRITICAL | always for a real break |
| R11 | SHOULD | WARNING | never |
| no-circular | (dependency-cruiser warn) | WARNING | never |
| pragmatism | remark | SUGGESTION | never |

Legacy files: the baseline lists 35 old edges, and the skill says not to add "more of the same" to a legacy
file. A NEW violation on an added line of a legacy file is a real finding; the old lines are not.
