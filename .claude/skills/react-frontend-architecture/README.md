# react-frontend-architecture

Team-owned skill (ours, not vendored, so not in `skills-lock.json`). It decides where frontend code lives and
how it is split: placement, boundaries, file anatomy, naming and the data-layer shape for `client/src` and
any React / Next.js App Router app.

**Current version: 1.1.0** (see [Changelog](#changelog))

This file is for people who maintain the skill. **The agent never reads it.** Claude Code loads the
`name` and `description` from `SKILL.md`, then the `SKILL.md` body when the skill triggers, then a
`references/` file only when the table at the end of `SKILL.md` says the situation applies. Anything the
agent must know goes into `SKILL.md` or a reference, never here.

## Layout

```
react-frontend-architecture/
├── README.md                     maintainers' guide + changelog (agent never reads it)
├── SKILL.md                      loaded on trigger: 14 core rules, placement tree, component anatomy,
│                                 data-layer example, review checklist and severity guide
├── references/                   loaded on demand; line 3 of each file says "Read when …"
│   ├── folder-structure.md       feature vs shared, promotion, judging a repo's structure
│   ├── components.md             splitting, composition patterns, props and handler naming
│   ├── data-layer.md             queries, mutations, hooks, API client, errors, state homes, prefetch
│   ├── constants-types-config.md constants, enums, lookup tables, types, env/config, utils vs lib
│   ├── nextjs-app-router.md      what goes in src/app, 'use client', server-only, Server Actions
│   ├── enforcement.md            lint/CI for these rules (Biome rules, ESLint equivalents)
│   └── devdigest-client.md       the only repo-specific file: real paths, conventions, open tasks
└── evals/                        `claude plugin eval` suite (schema 1.1)
    ├── places-notes-feature/     writing: build a feature, grade placement and data layer (6 graders)
    ├── reviews-structural-diff/  reviewing: planted problems in files/pr.diff (9 graders, needs --scaffold)
    └── split-and-share-decision/ planning on a pre-migration snapshot from git (4 graders, needs --scaffold)
```

Why it is not one big file:

- **`references/` stays separate on purpose.** `SKILL.md` is ~240 lines; the references add ~37 KB. Merged,
  every trigger would load all of it, mostly irrelevant to the task at hand. Anthropic's skill guidance is a
  body under 500 lines with references one level deep, read conditionally. A reference costs nothing until
  the agent opens it.
- **`evals/` layout is the format the runner discovers**: one folder per case with `case.yaml`, `prompt.md`
  and `graders/*.md`, plus `files/` and a scaffold script where needed. Flattening it breaks
  `claude plugin eval`.
- **Sources stay with the rules they support.** Each reference file ends with the key sources for its
  topic; the one-off research the rules were distilled from is not kept.

## Rule IDs

Rules are defined only in `SKILL.md` § Core rules. Groups: `STR` structure, `CMP` components, `DATA` data
layer, `NXT` Next.js boundaries, `NAME` naming, `CNS` constants and types. Graders, references, the review
checklist and the reviewer's findings all cite these IDs, so:

- Never renumber an ID or reuse it for a different rule. A removed rule's ID stays retired; say so in the
  changelog.
- A new rule takes the next free number in its group.

## Changing the skill

1. **Put the change where it belongs.**
   - A rule, or anything the agent needs on every task → `SKILL.md`.
   - Detail needed only in some situations → the matching reference. A new reference also needs a row in the
     "Reference files" table in `SKILL.md` and a "Read when …" line at its top.
   - DevDigest paths, client conventions, open tasks → `references/devdigest-client.md`.
2. **Keep the cross-links in sync** inside `SKILL.md`: the `description` (trigger words, ≤1024 chars), the
   decision tree, the review checklist and the reference table.
3. **Check who points here** when the skill's scope changes: `client/CLAUDE.md`,
   `react-best-practices/SKILL.md` and `examples.md` (they hand placement and splitting over to this skill).
   `grep -rn react-frontend-architecture --exclude-dir=node_modules .` lists them.
4. **Update or add an eval** when what the agent should do changes. One grader checks one rule.
5. **Run the evals** (below).
6. **Bump the version** at the top of this file and **add a changelog entry**.

### Versioning

Semver, judged by what the agent does, not by how much text changed:

| Bump | When |
|---|---|
| MAJOR | A rule is removed or reversed, an ID is retired, or a severity changes, so the same code gets a different review verdict |
| MINOR | New rule, new reference, new eval case, new triggers in the `description`; nothing earlier is contradicted |
| PATCH | Wording, examples, typos, grader fixes; the agent should behave the same |

## Running the evals

From the repo root. Every run is a full Claude session (3 runs per case by default), so it costs money.

```sh
# whole suite
claude plugin eval .claude/skills/react-frontend-architecture --scaffold --allow-tools Bash Write Edit

# one case, one run, while iterating on a rule
claude plugin eval .claude/skills/react-frontend-architecture --case reviews-structural-diff --runs 1 \
  --scaffold --allow-tools Bash Write Edit
```

- `--scaffold` runs each case's `place-files.sh`: `reviews-structural-diff` gets its diff, and
  `split-and-share-decision` gets the PR routes as they were at commit `b0c9bf6`, before the client migration.
- By default the runner also runs a no-skill baseline and reports the score delta. That delta is the number
  that shows the skill is worth keeping.
- Results go to `evals/results/<timestamp>/`. They are local output; don't commit them.

## Changelog

Newest first. Each entry: version, date (YYYY-MM-DD), then Added / Changed / Removed / Fixed, citing rule IDs
and file names.

<!--
### X.Y.Z — YYYY-MM-DD
**Added**
- …
**Changed**
- RULE-ID: what changed and why.
**Removed**
- …
**Fixed**
- …
-->

### 1.1.0 — 2026-11-30

The client now follows the skill, so the repo-specific notes describe the migrated code.

**Changed**
- CNS-1 and the data-layer notes: value imports from `@devdigest/shared` work (`next.config.mjs` maps the
  package's `.js` specifiers to `.ts`); only types still use `import type`. Runtime validation with the shared
  Zod schemas stays a separate task.
- `references/enforcement.md` maps each mechanical rule to the Biome rule that enforces it in
  `client/biome.json` (ESLint names kept as equivalents).
- `references/devdigest-client.md`: paths for the `(app)` route group, thin server pages, `routes.ts`,
  provider/context modules, typed messages and the test helpers.
- Evals: `places-comments-feature` → `places-notes-feature`, because comment queries now exist in the
  client; `split-and-share-decision` reads a snapshot of the PR routes from commit `b0c9bf6` via its
  scaffold script, because the live code no longer has the problems it tests.

**Removed**
- The legacy-shapes table and the "type-only" convention: the shapes they described are gone.

### 1.0.0 — 2026-11-29

Initial version, distilled from a one-off research pass (283 sources; the key ones are cited at the end of each reference file).

**Added**
- `SKILL.md` with 14 core rules: STR-1–3, CMP-1–3, DATA-1–4, NXT-1–2, NAME-1, CNS-1. Each rule has a reason
  and a default severity; rules marked *(convention)* are team choices.
- "Where does this code go?" decision tree, component anatomy, a data-layer example (`queryOptions` /
  `mutationOptions` factories with thin hooks), a review checklist and a severity guide.
- Seven references: `folder-structure`, `components`, `data-layer`, `constants-types-config`,
  `nextjs-app-router`, `enforcement`, `devdigest-client`.
- Three eval cases with 19 graders: `places-comments-feature`, `reviews-structural-diff`,
  `split-and-share-decision`.
