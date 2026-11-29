# Folder structure

Read when deciding where a new feature or folder goes, promoting code to shared, or judging a repository's
overall structure.

## Contents
- Pick the structure by app size
- Colocation and the promotion ladder
- Dependency direction
- Shared UI vs domain components
- Nesting depth
- Anti-patterns
- Sources

## Pick the structure by app size

No authoritative source gives numeric thresholds. Switch when the current shape causes friction: a crowded
`components/` that mixes generic and domain pieces, features you can't find, or one change touching many
technical folders.

| Strategy | Shape | Fits |
|---|---|---|
| Type-based | `components/ hooks/ utils/` | Prototypes and small apps |
| Feature- or route-based | Domain at the top, technical segments inside | The default for growing apps |
| bulletproof-react | Feature-based plus lint-enforced import zones | Medium and large SPAs and Next.js apps |
| Feature-Sliced Design | `app / pages / widgets / features / entities / shared` | Large teams that want a standard vocabulary; heavy for small apps |

In a Next.js App Router app the route tree already gives the feature split: route-only code lives in the
route's `_components/`, shared code lives outside `app/` (see `nextjs-app-router.md`). Don't design the
structure up front: start flat, write real code, reorganize when friction appears. A feature or route holds
only the segments it needs; don't scaffold empty folders.

## Colocation and the promotion ladder

"Place code as close to where it's relevant as possible" (Kent C. Dodds). Things that change together live
together: component, test, styles, helpers, constants.

Promotion, one step at a time and only when a new consumer appears:

```
same file → component folder → route/feature level → shared (src/components, src/lib)
```

- Promote when a second route or feature needs the code. A third duplicate is also a fair trigger.
- Move code into shared only if it carries no route-specific knowledge. A component that knows about one
  page's data shape is not shared code, even if two places render it.
- Moving code back down is fine when consumers disappear.
- Prefer duplication over the wrong abstraction: extract a shared piece once the common shape is clear.

## Dependency direction

```
shared (src/components, src/lib, src/vendor)  →  routes/features (src/app/<route>)  →  pages
```

- Shared code never imports from `src/app` or from a feature.
- Features and routes don't import each other. If two routes need the same thing, promote it; if a page
  needs pieces of two features, compose them in the page.
- No deep imports into another feature's internals.

This is the rule most worth enforcing with a linter (see `enforcement.md`), because it is the one that
silently decays.

## Shared UI vs domain components

- **Generic primitives** (`Button`, `Dialog`, `Tabs`) have no domain knowledge and live in the shared UI
  layer. In this repo that is `src/vendor/ui` (`@devdigest/ui`): reuse it before writing a new primitive.
- **Domain components** (`FileCard`, `PRRow`) compose primitives. They live with their route, or in
  `src/components` once two routes use them.
- Identify repetition before creating a shared component, to avoid the wrong abstraction.

## Nesting depth

Keep nesting shallow: about three or four folder levels inside `src`, and at most two levels inside a
component (`Name/` and one nested sub-component folder). Deeper nesting usually means a module wants
splitting or promoting.

## Anti-patterns

- A global `components/` or `hooks/` folder that holds code used by one route.
- Promoting on the first reuse idea ("we might need this elsewhere").
- Cross-feature imports "just this once".
- Empty scaffolded folders (`api/`, `stores/`, `types/`) nobody fills.
- Barrel `index.ts` files as a "public API" (see SKILL.md STR-3); use a deep-import lint ban instead.

## Sources

- [Colocation](https://kentcdodds.com/blog/colocation) — Kent C. Dodds
- [AHA Programming](https://kentcdodds.com/blog/aha-programming) — Kent C. Dodds
- [bulletproof-react: project structure](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) — Alan Alickovic
- [React folder structure](https://www.robinwieruch.de/react-folder-structure/) — Robin Wieruch
- [Delightful React file/directory structure](https://www.joshwcomeau.com/react/file-structure/) — Josh Comeau
- [Feature-Sliced Design: layers](https://feature-sliced.design/docs/reference/layers)
- [React FAQ: file structure](https://legacy.reactjs.org/docs/faq-structure.html) — "don't spend more than five minutes"
- [Presentation domain data layering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html) — Martin Fowler
