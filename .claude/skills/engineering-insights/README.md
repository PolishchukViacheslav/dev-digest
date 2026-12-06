# engineering-insights

Team-owned skill (ours, not vendored, so not in `skills-lock.json`). At the end of a coding task it appends
substantial, non-obvious findings from the session to the nearest `INSIGHTS.md`, so the next session starts
with them.

**Current version: 1.0.0** (see [Changelog](#changelog))

This file is for people who maintain the skill. **The agent never reads it.** Claude Code loads the `name`
and `description` from `SKILL.md`, then the `SKILL.md` body when the skill runs. Anything the agent must know
goes into `SKILL.md`, never here.

## How it fits

```
.claude/skills/engineering-insights/
├── README.md     maintainers' guide + changelog (agent never reads it)
└── SKILL.md      8 steps: read the file → collect → filter → dedupe → append → session note → finish
```

The skill is one half of the **Insights loop** in the root `CLAUDE.md`:

- **Start of a task:** the agent reads the nearest `INSIGHTS.md` (this is in `CLAUDE.md`, not in the skill).
- **End of a task:** the agent runs this skill, which writes to the same file.

It writes to these files, and the list appears in three places: the skill's `description`, the root
`CLAUDE.md` Insights loop, and here.

| File | Scope |
|---|---|
| `server/src/modules/repo-intel/INSIGHTS.md` | repo-intel module |
| `server/INSIGHTS.md` | server |
| `client/INSIGHTS.md` | client |
| `reviewer-core/INSIGHTS.md` | reviewer-core |
| `e2e/INSIGHTS.md` | e2e |
| `INSIGHTS.md` | cross-package |

Every file has the same sections, and the skill appends "at the end of its section": What Works, What
Doesn't Work, Codebase Patterns, Tool & Library Notes, Recurring Errors & Fixes, Session Notes, Open
Questions.

Other skills feed it too: `onion-architecture` tells the agent to record layering gotchas here with the rule
ID.

Why `SKILL.md` is so short: it runs after every coding task, so every extra line is paid on every run.

## Changing the skill

1. **Adding or removing an `INSIGHTS.md`**: update the `description`, the root `CLAUDE.md` Insights loop and
   the table above. A new file copies the section headings from an existing one.
2. **Renaming or adding a section**: change it in all six files at once.
3. **Changing the entry format** (`- YYYY-MM-DD — <finding> → <what to do> (path:line)`): old entries stay
   as they are, because the files are append-only. Say in the changelog from which date the new format
   applies.
4. **Keep the trigger list in the `description`** ("end of every coding task", "after fixing a bug", "wrap up",
   …). It is what makes the skill fire.
5. **Check by hand** (below).
6. **Bump the version** at the top of this file and **add a changelog entry**.

### Versioning

Semver, judged by what the agent does, not by how much text changed:

| Bump | When |
|---|---|
| MAJOR | The append-only rule, the entry format or the section set changes; a target file is removed |
| MINOR | A new target file, a new trigger, a new kind of finding to collect |
| PATCH | Wording, examples, typos; the agent should behave the same |

## Checking

There is no eval suite yet. Check a change by hand: finish a small coding task in a fresh session and
confirm that the skill

- picked the right file (nearest above the files involved; several packages → root),
- added at most 5 entries, each at the end of its section with a date and `path:line` evidence,
- added a Session Notes line only if it added entries, or replied "No new insights",
- changed no existing line (`git diff` on the file shows only additions).

## Changelog

Newest first. Each entry: version, date (YYYY-MM-DD), then Added / Changed / Removed / Fixed.

<!--
### X.Y.Z — YYYY-MM-DD
**Added**
- …
**Changed**
- …
**Removed**
- …
**Fixed**
- …
-->

### 1.0.0 — 2026-11-22

Initial version. Replaces the `/insight` slash command (`.claude/commands/insight.md`), which the user had to
call by hand and which appended one line per call to the bottom of a package's file.

**Added**
- `SKILL.md`: the agent runs it itself at the end of every coding task and on the other triggers in the
  `description`.
- A filter for what is worth keeping (not obvious from code or docs, saves 5+ minutes or prevents a wrong
  change, actionable cold), dedupe against the file, and at most 5 entries per run.
- Per-section append with `- YYYY-MM-DD — <finding> → <what to do> (path:line)`, one Session Notes line
  per run that added entries, and append-only corrections.
- In the same change: the section headings in all `INSIGHTS.md` files, the new
  `server/src/modules/repo-intel/INSIGHTS.md` and the Insights loop in the root `CLAUDE.md`.
