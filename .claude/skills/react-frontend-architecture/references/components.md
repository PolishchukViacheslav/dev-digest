# Components

Read when splitting a component, choosing a composition pattern, designing props, or naming handlers and
props.

## Contents
- When to split, and when not to
- Container/presentational today
- Composition patterns
- Props API
- Naming
- Exports
- Anti-patterns
- Sources

## When to split, and when not to

Split along responsibility and state boundaries. Good reasons:

- **Mixed responsibilities.** "A component should ideally only be concerned with one thing" (react.dev).
- **Irrelevant state.** The component manages state that has nothing to do with its job; extract the part
  that owns it.
- **Mutually exclusive states in tangled JSX.** Use one early return per visible state and a `Layout` that
  takes `children`:

  ```tsx
  // before
  return <Card>{isLoading ? <Spinner /> : data.length === 0 ? <Empty /> : <List items={data} />}</Card>;
  // after
  if (isLoading) return <Layout><Spinner /></Layout>;
  if (data.length === 0) return <Layout><Empty /></Layout>;
  return <Layout title="Items"><List items={data} /></Layout>;
  ```
- **Reuse** of a part, or an edge case that needs its own test.
- **You have to scroll** to understand what it does.
- **Mapped lists**: extract the list item into its own component.

Don't split when none of these apply, when the split would only add pass-through props, or when
understanding the behaviour would mean jumping across many files. Each component should either implement
things or compose others, not half of each.

Over ~200 lines or more than 5–7 props is a review *signal*: look for one of the reasons above. Report it as
a `suggestion` only if you find one.

## Container/presentational today

Dan Abramov retracted the strict "smart vs dumb" split in 2019: hooks do the same job "without an arbitrary
division". Today:

- Data access lives in hooks (client) or in Server Components (server).
- Most components just receive props and render.
- Split by environment (server vs client) and data access, not by "smart" and "dumb".

## Composition patterns

**Children and slots.** Before context, pass JSX as `children`. Threading props through components that
don't use them usually means a component wasn't extracted: `<Layout posts={posts} />` becomes
`<Layout><Posts posts={posts} /></Layout>`. Use named slots (`title`, `actions`, `icon`) for several holes.
Element props (`icon={<Icon />}`) are the default; render functions only when the parent must pass data in.

**Variant components instead of boolean modes.** Each boolean doubles the possible states. Instead of
`<Composer isThread isEditing={false} showAttachments />`, build `ThreadComposer` and `EditComposer` from
shared parts. "Share internals without sharing a single monolithic parent."

**Compound components** when parts share implicit state (`Tabs` + `Tab` + `TabPanel`): share state through
context, and have each part throw if used outside its parent. Don't use them for single-use code. Under RSC,
expose parts as named exports, not static members (`Menu.Item` arrives as `undefined` in a Server
Component).

**Headless logic.** When complex behaviour must be reused across different visuals, put it in a hook
(`useDropdown`) and let callers render. Prefer a mature library (React Aria, Downshift) over building one.

## Props API

- Model mutually exclusive prop shapes as a discriminated union:
  ```tsx
  type BannerProps =
    | { variant: "info"; message: string }
    | { variant: "action"; message: string; actionLabel: string; onAction: () => void };
  ```
- Type props as `NameProps` (no `I` prefix). Wrappers of native elements extend `ComponentProps<"button">`.
- In React 19, `ref` is a regular prop: no `forwardRef` in new code.
- Controllable state follows `value` / `defaultValue` / `onValueChange` (`open` / `defaultOpen` /
  `onOpenChange`).
- Explicit props are fine when the data's users are visible. Spread `{...props}` with restraint: heavy
  spreading suggests the component should be split and given `children`.

## Naming

| Thing | Convention |
|---|---|
| Component | PascalCase, never anonymous |
| Hook | `use` + PascalCase, named by purpose (`useGetComments`), only if it calls hooks; otherwise drop `use` |
| Handler inside a component | `handleX` (`handleSubmit`) |
| Handler prop | `onX`, named after the app intent (`onApprove`, not `onButtonClick`) |
| Props type | `NameProps` |
| Component file and folder | PascalCase, same name as the component |

## Exports

- Named exports everywhere. Default exports only where the framework requires them (Next.js special files,
  `React.lazy`). `next/dynamic` can load a named export: `import("./X").then((m) => m.X)`.
- A component file exports only components (SKILL.md CMP-3).
- No `index.ts` re-export files (SKILL.md STR-3). Import `./FileCard/FileCard` directly.

## Anti-patterns

- A component defined inside another component, or nested `renderX()` functions.
- Boolean "mode" props multiplying (`isCompact`, `isInline`, `isEditing` on one component).
- A "container" wrapper whose only job is to call a hook and pass everything down.
- Splitting a cohesive component into many files only to satisfy a line limit.
- Shared "generic" components with domain props bolted on.

## Sources

- [Thinking in React](https://react.dev/learn/thinking-in-react) and [Your first component](https://react.dev/learn/your-first-component) — react.dev
- [Passing data deeply with context](https://react.dev/learn/passing-data-deeply-with-context) — react.dev (children before context)
- [When to break up a component](https://kentcdodds.com/blog/when-to-break-up-a-component-into-multiple-components) — Kent C. Dodds
- [Components composition: how to get it right](https://www.developerway.com/posts/components-composition-how-to-get-it-right) — Nadia Makarevich
- [Component composition is great btw](https://tkdodo.eu/blog/component-composition-is-great-btw) — TkDodo
- [Avoid boolean props](https://github.com/vercel-labs/agent-skills/tree/main/skills/composition-patterns) — vercel-labs composition patterns
- [Compound components with hooks](https://kentcdodds.com/blog/compound-components-with-react-hooks) — Kent C. Dodds
- [Discriminated unions](https://www.totaltypescript.com/discriminated-unions-are-a-devs-best-friend) — Total TypeScript
- [Fast Refresh](https://nextjs.org/docs/architecture/fast-refresh) — Next.js (component-only modules)
- [Please stop using barrel files](https://tkdodo.eu/blog/please-stop-using-barrel-files) — TkDodo
- [Server and client boundary](https://nextjs.org/docs/app/guides/server-and-client-boundary) — Next.js
