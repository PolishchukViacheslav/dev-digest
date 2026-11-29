# onion-architecture

Team-owned skill (ours, not vendored, so not in `skills-lock.json`). Onion Architecture for the DevDigest
backend (`server/src`): which ring a file belongs to, which imports are allowed, and where routes, services,
ports, repositories, mappers, adapters, jobs and transactions go.

**Current version: 1.0.0** (see [Changelog](#changelog))

This file is for people who maintain the skill. **The agent never reads it.** Claude Code loads the
`name` and `description` from `SKILL.md`, then the `SKILL.md` body when the skill triggers, then
`examples.md` or `migration.md` only when `SKILL.md` says the situation applies. Anything the agent must know
goes into those files, never here.

## Layout

The skill explains the rules; dependency-cruiser and a hook enforce them. Both halves change together.

```
.claude/skills/onion-architecture/
├── README.md          maintainers' guide + changelog (agent never reads it)
├── SKILL.md           loaded on trigger: rules R1–R11, rings → files, "where does it go", workflows
│                      (writing, hook blocked an edit, legacy file, reviewing, auditing), enforcement
├── examples.md        on demand: canonical module, transactions (R5), tests by ring (R11), bad → good pairs
├── migration.md       on demand: baseline state per module, migration recipe, pitfalls
└── references.md      sources behind each rule; for humans, the agent is told not to fetch them

Enforcement, outside the skill folder:
server/.dependency-cruiser.cjs                    R1–R4, R7–R10 as rules named R<n>-… (+ no-circular warning)
server/.dependency-cruiser-known-violations.json  legacy baseline: 35 edges on 2026-11-29 (30 errors, 5 cycles)
server/package.json                               arch:check (whole tree), arch:baseline (rewrite baseline)
.claude/hooks/onion-arch-check.sh                 PostToolUse on Edit/Write of server/src/**/*.ts, exit 2 on a new violation
.claude/settings.json                             registers that hook
.claude/rules/onion-architecture.md               path-scoped rule for server/src/**: "load the skill"
```

Why it looks like this:

- **Flat files, no `references/` folder.** `SKILL.md` is ~110 lines and there are only two on-demand files.
  A folder would add nothing until there are more.
- **The rule file exists because skills under-trigger.** Its three lines load whenever the agent works with
  files under `server/src/**` and tell it to load the skill before it writes code there.
- **The hook checks only the edited file** (~0.3 s), so it can run after every edit.

## Rule IDs

Rules are defined in the table in `SKILL.md`. The IDs `R1`–`R11` are also the prefixes of the
dependency-cruiser rule names (`R2-routes-are-thin`), and **every baseline entry stores that name**. So:

- Never renumber an ID or reuse it for a different rule. Renaming a depcruise rule un-ignores every
  baselined edge for it, and the hook starts blocking legacy files.
- A removed rule's ID stays retired; say so in the changelog. A new rule takes `R12`.
- R5, R6 and R11 are review-only (no depcruise rule). If you automate one, keep its ID.

## Changing the skill

1. **Change the text and the enforcement together.** A rule marked `depcruise` in the `SKILL.md` table needs
   the matching edit in `server/.dependency-cruiser.cjs`; keep the "Enforced by" column true.
2. **A stricter rule can find existing violations.** Fix them, or regenerate the baseline with
   `pnpm arch:baseline` as a deliberate step of the same change. Check with `git diff` that only the expected
   edges appeared, and list them in the changelog. The agent is told never to do this; only people do.
3. **Keep the numbers in sync.** The baseline count appears in `SKILL.md` (Enforcement) and `migration.md`
   ("Where we are"). Update both when the baseline changes, including when a migration removes edges.
4. **Keep the cross-links in sync.** The `description` (trigger words, ≤1024 chars), the hook's error
   message, `.claude/rules/onion-architecture.md` and `server/CLAUDE.md` (it points to "Rules R1–R11").
   `grep -rn onion-architecture --exclude-dir=node_modules .` lists everything that points here.
5. **Update `examples.md`** when the canonical module shape changes.
6. **Verify** (below).
7. **Bump the version** at the top of this file and **add a changelog entry**.

### Versioning

Semver, judged by what the agent and the checks do, not by how much text changed:

| Bump | When |
|---|---|
| MAJOR | A rule is removed or reversed, an ID is retired, a severity changes, or a depcruise rule gets stricter so code that passed now fails |
| MINOR | New rule, new on-demand file, a review-only rule becomes enforced without new failures, new triggers in the `description` |
| PATCH | Wording, examples, typos, baseline shrinking after a migration; the agent and checks behave the same |

## Verifying

From `server/`:

```sh
pnpm arch:check                     # whole tree, new violations only (~0.5 s); must pass
pnpm -s exec depcruise src --config .dependency-cruiser.cjs --no-ignore-known --output-type err-long
                                    # everything, baseline included: shows the legacy count
pnpm typecheck
```

The hook, without an agent session (from the repo root; exit 0 = pass, exit 2 = blocked):

```sh
printf '{"tool_input":{"file_path":"server/src/modules/repos/routes.ts"}}' | .claude/hooks/onion-arch-check.sh; echo $?
```

There is no eval suite yet. Agent behaviour (does it build inside-out, does it fix the direction instead of
touching the baseline, does it cite rule IDs in reviews) is checked only by hand. `claude plugin eval`
cases in the shape of `react-frontend-architecture/evals/` would cover it.

## Changelog

Newest first. Each entry: version, date (YYYY-MM-DD), then Added / Changed / Removed / Fixed, citing rule IDs
and file names.

<!--
### X.Y.Z — YYYY-MM-DD
**Added**
- …
**Changed**
- R<n>: what changed and why.
**Removed**
- …
**Fixed**
- …
-->

### 1.0.0 — 2026-11-29

Initial version.

**Added**
- `SKILL.md` with rules R1–R11 (MUST/SHOULD, enforcement per rule), rings → files table, "where does it go"
  list and workflows for writing, a blocked edit, legacy files, reviewing and auditing.
- `examples.md`, `migration.md`, `references.md`.
- Enforcement: `server/.dependency-cruiser.cjs` (R1–R4, R7–R10, `no-circular`), a baseline of 35 legacy
  edges (30 errors, 5 cycle warnings), `arch:check` / `arch:baseline` scripts, the PostToolUse hook
  `.claude/hooks/onion-arch-check.sh` and the path-scoped rule `.claude/rules/onion-architecture.md`.
