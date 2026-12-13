# Spec: Project Context — repository docs attached to reviewer agents and skills

| Field | Value |
|---|---|
| Status | Approved (2026-12-06, by the main session on the owner's delegation). The owner asked the main session to drive this feature end to end with the lightest implementation; the owner has not reviewed this spec line by line. |
| Owner | Product owner; decisions relayed by the main session |
| Date | 2026-12-06 · updated 2026-12-06 (answers folded in, ACs consolidated from 58 to 30) |
| Packages | server · client · reviewer-core (labelling each document block in the prompt) · shared contracts (`@devdigest/shared`, server source + client manual copy) |
| Related | none in `specs/` or `docs/plans/`. Prior art, not our code: the upstream template's SDD reference branch (a reference build of the same feature). Root `INSIGHTS.md` entries 2026-11-22 and 2026-11-30: anything that reaches the prompt can leak an answer key into reviewer experiments. |
| AC prefix | PC |

## Problem & goals

Reviewer agents judge a PR only by the diff, the PR text, linked skills and repo-intel context. They
cannot see the project's own written rules: specs, architecture docs, lessons learned. So a reviewer
cannot flag a change that breaks a documented invariant, such as "the `api/` module does not import
`db/` directly".

The repository already holds these rules as markdown files. DevDigest also has a prompt slot for
them that nothing fills: `PromptParts.specs`, rendered as `## Project context`
(`reviewer-core/src/prompt.ts:120-121`, `:194-197`, `:230`). The run executor passes no `specs`
(`server/src/modules/reviews/run-executor.ts:239-258`) and writes `specs_read: []` (`:341`).

We start with this feature because it is small and quickly shows whether a written spec changes
reviewer behaviour.

Goals, as observable outcomes:
1. On a per-repo **Project Context** page, a user sees every markdown document of the project that
   matches the search pattern, with its path, type and size in tokens, and can preview each one.
2. A user attaches documents by hand, in a chosen order, to an agent or to a skill, and sees how
   many tokens the attachments add to every review prompt.
3. Every review run of that agent adds the text of the attached documents to the prompt as untrusted
   data under `## Project context`. This needs no extra LLM call.
4. The run trace shows each document's path, its size in tokens and its status (used, truncated or
   skipped), plus the full text that was added.
5. Owner's acceptance scenario: a document states "the `api/` module does not import `db/` directly",
   a PR violates it, and the reviewer's finding names that document.

## Non-goals

- **Automatic document selection** from the PR content. This is a separate, later feature (owner).
- **Editing, creating, uploading, renaming or deleting documents from the UI.** Documents live in the
  repo, and the UI is view-only (owner). The design's Edit toggle and its new-file, new-folder and
  upload icons are dropped.
- **A coverage score.** The design's "78 COVERAGE" ring is dropped; the page shows "Used by N
  agents" instead (owner).
- **Versioning attachments.** Attaching or reordering documents does not create an agent or skill
  version (owner). The run trace records what was actually read.
- **Per-repo attachment lists.** Attachments are one workspace-level list of repo-relative paths per
  agent and per skill. They resolve against the PR's repo at run time (owner, lightest option).
- **An index, chunks or embeddings for documents.** Sizes are computed on the spot. The unused
  `code_chunks.source = 'docs' | 'spec'` table (`server/src/db/schema/context.ts:31-46`) stays unused.
  The footer drops the design's "last 5m ago": there is no index, and there is no reliable sync time.
- **Other new editor tabs.** Evals, Stats and CI on the agent editor, Evals on the skill editor, and
  "Run on evals" belong to later milestones.
- **Renaming other Prompt assembly blocks.** Only the Project context block label changes.
- **Changes to MCP tools or the CI / GitHub runner.**
- **Settings UI for the search pattern.** It is one server-level configuration value.
- **Feeding documents to other LLM features**, such as the PR brief, the intent classifier or the
  conventions extractor. The legacy copy in `client/messages/en/context.json` that mentions the PR
  brief is out of date.

## Users & flows

**Actors:** a reviewer or team lead in the studio UI, and the review run executor, a background job
started by "Run Review".

**Flow A — browse.** The user picks a repo in the app's repo switcher and opens **Project Context**
in the WORKSPACE section of the left nav. The page lists the matching documents, each with its path,
type badge and token estimate. The footer reads "N files · ≈T tokens total". Selecting a document
shows a rendered, read-only preview and "Used by N agents". A filter box narrows the list. Refresh
re-reads the clone as it is now.

**Flow B — attach to an agent (Agent editor → Context tab).**
- The tab header shows "Project context · N of M attached" and a repo select. The select defaults to
  the workspace repo that was synced most recently, and the user can switch it.
- The list shows the documents of the selected repo. Attached documents come first, in attach order.
- Ticking, unticking or reordering a document saves at once, by drag or arrow keys. This is the same
  behaviour as the existing Skills tab
  (`client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/SkillsTab.tsx:3`, `:75-81`).
- Documents the agent inherits from its linked skills are listed read-only, with the skill's name.
- The footer shows "≈ T tokens" and the note "Injected as an untrusted block (## Project context)
  into every run." A warning appears when the total exceeds the budget.
- Attached paths that do not exist in the selected repo are flagged "not in this repo" and can be
  detached.

**Flow C — attach to a skill (Skill editor → Context tab).** The tab works like Flow B. Its heading
reads "Project context to use · N attached" and its note reads "Any agent using this skill inherits
these documents". A "Serializes as" box previews `## Project specifications` followed by
`- <path>` lines. This box is UI only.

**Flow D — review run (background).**

```mermaid
flowchart TD
  start((Run starts for agent A on a PR of repo R)) --> direct[A's attached paths, in A's order]
  direct --> inherited[Then the attached paths of each enabled skill linked to A, in A's skill order]
  inherited --> dedupe[Dedupe by path: first occurrence wins]
  dedupe --> any{Any paths?}
  any -- no --> same[Prompt identical to today]
  any -- yes --> clone{R has a clone?}
  clone -- no --> missAll[Every path: skipped_missing]
  clone -- yes --> each[For each path in order]
  each --> exists{In R's clone?}
  exists -- no --> miss[skipped_missing]
  exists -- yes --> safe{Passes read rules, valid UTF-8?}
  safe -- no --> unread[unreadable]
  safe -- yes --> budget{Fits remaining 16,000-token budget?}
  budget -- yes --> used[used: block labelled with its path]
  budget -- partly --> trunc[truncated, with a visible marker]
  budget -- none left --> over[over_budget]
  used --> engine[Assemble prompt; same LLM calls as today]
  trunc --> engine
  same --> engine
  missAll --> engine
  miss --> engine
  unread --> engine
  over --> engine
  engine --> trace[Run-log line + trace specs_read + Prompt assembly block]
```

**Flow E — inspect a run.** In the run drawer, open the trace. Configuration → "Specs read" lists
each document with its tokens and status. Prompt assembly → "Project context — attached specs
(untrusted)" expands to the full injected text.

## Design sources & gaps found

| Source | What it shows |
|---|---|
| [`assets/project-context/page.png`](assets/project-context/page.png) (Project Context page) | Left nav "Project Context"; a list of bare filenames under the header `.devdigest/specs/`; new-file / new-folder / upload / refresh icons; Preview/Edit toggle; "Used by 3 agents"; "78 COVERAGE" ring; footer "Indexed: 12 files · 1,240 chunks / last 5m ago". |
| [`assets/project-context/agent-context-tab.png`](assets/project-context/agent-context-tab.png) (Agent editor → Context) | Tabs Config · Skills · Context · Evals · Stats · CI; "Project context · 2 of 7 attached"; filter box; rows with drag handle, checkbox, filename, directory, type badge and Preview; attached rows first; footer "≈ 317 tokens" and the untrusted-block note. |
| [`assets/project-context/skill-context-tab.png`](assets/project-context/skill-context-tab.png) (Skill editor → Context) | "Project context to use · 1 attached"; inheritance note; the same rows; "SERIALIZES AS" box `## Project specifications` / `- specs/public-api.md`. |
| [`assets/project-context/run-trace.png`](assets/project-context/run-trace.png) (Run drawer → trace) | Configuration "Specs read" with paths only; Prompt assembly block "Project context — attached specs (untrusted)" with copy and expand. |
| `reviewer-core/src/prompt.ts:194-197` | Spec blocks are wrapped as untrusted but labelled `spec-0`, `spec-1`… instead of by path. |
| `server/src/vendor/shared/contracts/trace.ts:88` | `specs_read` is `string[]`: no tokens, no status. |
| `client/…/RunTraceDrawer/_components/TraceBody/TraceBody.tsx:38-50`, `:84-85`; `client/messages/en/runs.json:50` | The "Specs read" chips and a specs prompt block already exist. The block is labelled "Project context (dynamic)". |
| `client/src/vendor/ui/nav.ts:21-36`; `client/messages/en/shell.json:20` | No Project Context nav item or route yet; the label `nav.context` exists. |
| `server/src/db/schema/agents.ts:9-12`, `skills.ts:5-9` | Agents and skills are workspace-scoped, not repo-scoped. |

Gaps the design does not cover, and how each was settled:

- **G1. Workspace-wide agents vs repo-relative paths.** Settled: one workspace-level path list per
  agent and per skill. Paths resolve against the PR's repo; a path missing there is
  `skipped_missing`. → PC-AC6, PC-AC8, PC-AC11, PC-AC26.
- **G2. No budget for injected text.** Settled: 16,000 estimated tokens per LLM call, with a
  truncation marker and `over_budget` for documents past the limit. → PC-AC18, PC-AC19.
- **G3. The model cannot cite a document.** Blocks are labelled `spec-N`, and nothing in the prompt
  asks the model to cite. Settled: blocks are labelled by path, and a trusted instruction asks for
  the path in findings. → PC-AC9, PC-AC10.
- **G4. Which revision is read.** Settled: the clone's default branch as of the last sync, not the PR
  head (`server/src/adapters/git/simple-git.ts:215-226`). → PC-AC8.
- **G5. "Serializes as" heading differs from the prompt heading.** Settled: the box is a UI preview
  only and keeps the design heading. → PC-AC7.
- **G6. Bare filenames are ambiguous.** → PC-AC2 shows the full path.
- **G7. Uncovered states:** not cloned, no repos, empty, loading, error, vanished document, too-large
  or unreadable file, truncated list. → PC-AC21 to PC-AC25, PC-AC29.
- **G8. An attached document is missing from the shown repo.** → PC-AC26.
- **G9. The agent tab hides inherited documents.** → PC-AC30.
- **G10. Which repo the editor tabs show.** Settled: a repo select in the tab, defaulting to the
  most recently synced repo. → PC-AC5, PC-AC7.
- **G11. "Used by" and disabled agents or skills.** Settled: agents count whatever their own
  enabled state; disabled skills never count. → PC-AC4.
- **G12. Footer "last 5m ago".** Dropped (Non-goals). `last_polled_at` is set on clone and by
  polling, but not by resync (`server/src/modules/repos/repository.ts:76`,
  `server/src/modules/polling/routes.ts:62`).
- **G13. Dot-directories such as `.devdigest/specs/`.** Settled: standard glob rules apply, so a
  dot-directory matches only when the pattern names it; the empty state shows the pattern in use. →
  PC-AC1, PC-AC22.
- **G14. Map-reduce repeats the section in every per-file call.** Accepted; the cost is noted in
  Non-functional.
- **G15. Arbitrary paths sent to the attach API.** → PC-AC15.
- **G16. Accessibility.** → PC-AC6 (arrow-key reorder) and the Non-functional section.
- **G17. Tenancy hole in a neighbouring route.** `GET /repos/:id/index-state` never checks that the
  repo belongs to the workspace (`server/src/modules/repo-intel/routes.ts:33-41`). → PC-AC16 requires
  the check on every new surface.

## Inputs & provenance

| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| Markdown files in a repo clone (paths + text) | Clone job on `POST /repos` / `POST /repos/:id/refresh` (`server/src/modules/repos/service.ts:47-59`, `:99-104`); repo-intel resync (`reset --hard origin/<default>`) | Written at clone/resync; read at list, preview and run start | **untrusted** (may hold injection text, symlinks, odd paths, binary data) | Not cloned → PC-AC21 (UI), PC-AC11 (run) |
| Clone presence | `repos.clone_path`, set only after a successful clone (`server/src/modules/repos/service.ts:59`) | Clone time | trusted | PC-AC21, PC-AC11 |
| Search pattern, default `**/{specs,docs,insights}/**/*.md` | Operator: one server-level configuration value | Server start | trusted | Default applies |
| Excluded directories (`node_modules`, `.git`, `dist`, `build`, `coverage`, `.next`, `out`, `vendor`) | Product constant, same list as the repo index (`server/src/modules/repo-intel/constants.ts`) | Build time | trusted | — |
| Agent's attached paths: ordered, workspace-level, repo-relative | User, Agent editor → Context tab | Edit time; read at run start | Trusted as a user choice, **validated** as data | Empty → no section (PC-AC20) |
| Skill's attached paths: ordered, workspace-level, repo-relative | User, Skill editor → Context tab | Edit time; read at run start | Same as the agent's paths | Empty → nothing inherited |
| Agent↔skill links, their order, the skill's global `enabled` flag | Existing Skills tab (`server/src/db/schema/agents.ts:55-66`); disabled skills are skipped at run time (`run-executor.ts:229-231`) | Edit time | trusted | Only direct attachments apply |
| Repo shown in a Context tab | Tab's repo select; default = the repo with the latest sync time (`last_polled_at`) | UI time | trusted | No repos → PC-AC21 |
| Repo of the Project Context page | App repo switcher (`client/src/lib/repo-context.tsx`) | UI time | trusted | No repos → PC-AC21 |
| PR's repo | PR row | Run start | trusted | — |
| Token estimate | ⌈characters ÷ 4⌉ of the decoded text | Request time / run start | derived | Unreadable → none (PC-AC24) |
| Caller's workspace | Auth context (`getContext`) | Request time | trusted | — |
| Run traces stored before this feature (`specs_read` as plain strings) | Past runs in `run_traces` | Earlier | trusted, legacy shape | PC-AC13 |

## Contracts (shape level)

New or changed shapes live in `@devdigest/shared`. Each is edited in the server source of truth
**and** mirrored to the client's manual copy, and server, client and reviewer-core must all
typecheck.

- **ProjectDoc** (new):
  `{ path: string (repo-relative, "/" separators, 1–512 chars), type: "specs" | "docs" | "insights" | "other", tokens: int ≥ 0 | null, status: "ok" | "too_large" | "unreadable", used_by: int ≥ 0 }`.
  The type is the deepest of `specs` / `docs` / `insights` in the path; custom roots get `other`.
- **ProjectDocList** (new):
  `{ repo_id: string, pattern: string, cloned: boolean, total_files: int ≥ 0, total_tokens: int ≥ 0, truncated: boolean, docs: ProjectDoc[] (≤ 1,000, path order) }`.
- **ProjectDocContent** (new):
  `{ path: string, type: ProjectDoc.type, tokens: int ≥ 0, content: string (≤ 2 MB) }`.
- **DocAttachments** (new; one list per agent and one per skill, at workspace level):
  `{ paths: string[] (ordered, unique, ≤ 50, each 1–512 chars) }`. A save replaces the whole ordered
  list, the same way agent↔skill links are set today.
- **InheritedDoc** (new, for PC-AC30): `{ path: string, skill_id: string, skill_name: string }`.
- **SpecRead** (new) and **RunTrace.specs_read** (changed): `specs_read` becomes `SpecRead[]`, where
  `SpecRead { path: string, tokens: int ≥ 0 (estimated tokens injected; 0 when skipped), status: "used" | "truncated" | "skipped_missing" | "over_budget" | "unreadable" }`.
  Traces stored as `string[]` must still parse and render.
  Status meanings:
  - `skipped_missing`: the path is not in the PR's repo clone (deleted, renamed, never there), or the
    repo has no clone.
  - `unreadable`: the path fails the read rules of PC-AC15 (symlink, outside the clone, over 2 MB,
    not `.md`, no longer matches the pattern) or is not valid UTF-8.
- **PromptAssembly.specs** (unchanged shape): the full `## Project context` text that was sent.
- **Agent, Skill, UpdateAgentBody, UpdateSkillBody, AgentVersionConfig** (unchanged). Attachments
  travel separately, so existing callers and version snapshots are unaffected.
- **SpecFile** (`server/src/vendor/shared/contracts/platform.ts:251-257`) exists unused under
  "Project Context". It may be reused or replaced.
- **Prompt, as the model sees it:**
  - The heading `## Project context`, then one untrusted block per document in resolved order. Each
    block is labelled with the document's repo-relative path.
  - A truncated document ends with a visible marker stating that it was cut.
  - The system message carries the existing injection guard. Only while the section is present, it
    also carries a short trusted instruction: a finding that violates an attached document names that
    document's path.

```mermaid
sequenceDiagram
  participant UI as Studio UI
  participant API as Server API
  participant Store as Attachment store
  participant Clone as Repo clone (fs)
  participant Exec as Run executor
  participant Eng as Review engine
  participant LLM as LLM provider
  UI->>API: list docs (repo)
  API->>Clone: walk + read matching .md (contained, ≤ 2 MB)
  API->>Store: all agent/skill path lists (used_by)
  API-->>UI: ProjectDocList (or cloned=false)
  UI->>API: save DocAttachments (agent or skill)
  API-->>UI: saved list, or 4xx with no change
  Exec->>Store: agent paths + enabled linked skills' paths
  Exec->>Clone: read each path from the PR's repo clone
  Note over Exec: skip and record failures; a doc never fails the run
  Exec->>Eng: labelled texts within 16,000 est. tokens
  Eng->>LLM: same calls as without context
  Exec-->>API: trace specs_read + prompt_assembly.specs + run-log line
```

Failure contract at each hop:
- A list or preview failure returns an error, and the UI shows it with a retry.
- An invalid attach request is rejected with 4xx and changes nothing.
- A document that cannot be read at run time is skipped and recorded. It never fails the run.
- LLM failures behave exactly as today.

## Acceptance criteria

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| PC-AC1 | P1 | WHEN the document list of a repo is requested, the system SHALL return every regular `.md` file in that repo's clone, reached without symbolic links, whose repo-relative path matches the configured search pattern (default `**/{specs,docs,insights}/**/*.md`, standard glob rules) and lies outside `node_modules`, `.git`, `dist`, `build`, `coverage`, `.next`, `out` and `vendor` directories. | integration test (fixture clone: matching, non-matching, excluded-dir, dot-dir and symlinked files; default and custom pattern) |
| PC-AC2 | P1 | WHEN a user opens Project Context from the WORKSPACE section of the left nav, the system SHALL list the active repo's documents, each with its full repo-relative path, type badge and estimated tokens (⌈characters ÷ 4⌉), above the footer "N files · ≈T tokens total". | unit test (client) + UI check |
| PC-AC3 | P1 | WHEN the user selects a document on the Project Context page, the system SHALL show a read-only preview of its full text, rendered as markdown without raw HTML, with unsafe link schemes neutralised, remote images not loaded, and no action to edit, create, upload, rename or delete documents. | unit test (client) + UI check |
| PC-AC4 | P1 | WHEN a document is selected on the Project Context page, the system SHALL show "Used by N agents", where N counts the distinct agents (enabled or not) whose attached paths include the document's path, either directly or through an enabled linked skill. | integration test |
| PC-AC5 | P1 | WHEN a user opens an agent's Context tab, the system SHALL show these elements: a repo select (default: the workspace repo synced most recently); that repo's documents, each with checkbox, drag handle, path, type badge and Preview, attached ones first in attach order; the header "Project context · N of M attached"; the footer "≈ T tokens" with the note "Injected as an untrusted block (## Project context) into every run.". | unit test (client) + UI check |
| PC-AC6 | P1 | WHEN a user ticks, unticks or reorders a document (by drag or by arrow keys) in an agent's or a skill's Context tab, the system SHALL save at once that agent's or skill's complete ordered list of repo-relative paths, storing paths only and no document text, without a new agent or skill version, so that the same list shows after a reload. | integration test (stored shape, version unchanged) + unit test (client) |
| PC-AC7 | P1 | WHEN a user opens a skill's Context tab, the system SHALL show: the same repo select and document list; the heading "Project context to use · N attached"; the note "Any agent using this skill inherits these documents"; a UI-only "Serializes as" box showing `## Project specifications` followed by one `- <path>` line per attached path, in order. | unit test (client) + UI check |
| PC-AC8 | P1 | WHEN a review run starts for agent A on a PR of repo R, the system SHALL read from R's clone (its default branch at last sync) the current text of A's attached paths, then of the attached paths of each enabled skill linked to A in A's skill order, keeping only the first occurrence of each path. | unit test (order + dedupe) + integration test (read at run time, not stored text) |
| PC-AC9 | P1 | WHEN at least one document is read for a run, the system SHALL add each document's text under `## Project context` as its own untrusted, delimited block labelled with its repo-relative path, keeping the injection guard in the system message and neutralising any delimiter-closing sequence in the text or the path. | unit test (prompt; document containing `</untrusted>`, path containing `"` and `>`) |
| PC-AC10 | P1 | WHERE the `## Project context` section is present, the system SHALL add a short trusted instruction to the system message saying that a finding which violates an attached document names that document's path. | unit test (prompt: present with documents, absent without) |
| PC-AC11 | P1 | IF an attached path is missing from the PR's repo clone (deleted, renamed, never in that repo, or no clone), fails the read rules of PC-AC15, or is not valid UTF-8, THEN the system SHALL skip that document and continue the run. | integration test |
| PC-AC12 | P1 | WHEN a run resolves project context, the system SHALL record each resolved path, in prompt order, in two places: (1) the trace's `specs_read`, with its estimated tokens injected and its status (`used`, `truncated`, `skipped_missing`, `over_budget`, `unreadable`); (2) one run-log line giving the injected count, the total tokens and each skipped path with its status. | integration test + log line (`project context: …` in the Live Log and the persisted trace log) |
| PC-AC13 | P1 | WHEN a run's trace is opened, the run drawer SHALL show each `specs_read` entry under Configuration → "Specs read" with its tokens and status (for older traces, plain-path entries show the path only), plus a Prompt assembly block titled "Project context — attached specs (untrusted)" that expands to the full injected text. | unit test (client, new and legacy trace shapes) + UI check |
| PC-AC14 | P1 | The system SHALL make the same number of LLM calls for a run with project context as for the same run without it. | unit test (counting fake provider) |
| PC-AC15 | P1 | The system SHALL accept for attachment, preview or inject only a repo-relative `.md` path that matches the search pattern and contains no `..` segment, NUL byte or leading `/`, and that, when read, resolves without symbolic links to a regular file of at most 2 MB inside the repo clone. An attach request with any other path is rejected whole, with a 4xx error and no change. | integration test (traversal, absolute, symlink-to-outside, oversize, non-`.md` fixtures) |
| PC-AC16 | P1 | IF a list, preview or attachment request names a repo, agent or skill outside the caller's workspace, THEN the system SHALL answer not-found and return no document data. | integration test |
| PC-AC17 | P1 | WHEN a document stating "the `api/` module does not import `db/` directly" is attached to an agent and that agent reviews a PR that adds such an import, the system SHALL produce a finding on the violating line whose text names the document's path. | command (live review on a fixture PR; at most 3 paid runs; pass if any run meets it) |
| PC-AC18 | P2 | IF the documents read for a run exceed 16,000 estimated tokens, THEN the system SHALL include them in order up to that budget, truncate the document that crosses it with a visible marker, and record each later document as `over_budget`. | unit test (oversized fixtures) |
| PC-AC19 | P2 | IF the estimated tokens of the attached set shown in a Context tab exceed 16,000, THEN the tab SHALL show a warning that documents past the budget will be truncated or skipped. | unit test (client) |
| PC-AC20 | P2 | IF no document is injected in a run, THEN the system SHALL send a prompt byte-for-byte identical to the one sent without this feature. | unit test (prompt) |
| PC-AC21 | P2 | IF the workspace has no repository, or the repo shown on the Project Context page or in a Context tab has no clone yet, THEN the system SHALL show a state that says so ("import a repository" or "repository not cloned yet") instead of an error or an empty list. | unit test (client) + UI check |
| PC-AC22 | P2 | IF no document matches the search pattern, THEN the Project Context page SHALL show an empty state that names the pattern in use. | UI check |
| PC-AC23 | P2 | IF loading the document list or a preview fails, or the selected document no longer exists in the clone, THEN the system SHALL show a message saying so, with a retry action, instead of a blank pane. | unit test (client) |
| PC-AC24 | P2 | IF a matching document is larger than 2 MB or is not valid UTF-8 text, THEN the system SHALL list it marked "too large" or "unreadable", with no token estimate, no preview and no attach checkbox. | integration test + unit test (client) |
| PC-AC25 | P2 | IF a repo has more than 1,000 matching documents, THEN the system SHALL list the first 1,000 in path order and show that the list is truncated, together with the total count. | integration test + UI check |
| PC-AC26 | P2 | IF an attached path is not among the documents of the repo shown in a Context tab, THEN the tab SHALL show it flagged "not in this repo", with a detach action. | unit test (client) |
| PC-AC27 | P2 | WHEN the user types in the filter box of the Project Context page or of a Context tab, the system SHALL show only documents whose path contains the text (case-insensitive), with a "no documents match" state when none do. | unit test (client) |
| PC-AC28 | P2 | WHEN the user activates refresh or retry on the Project Context page, the system SHALL re-read the document list from the clone as it is now, without syncing the clone. | integration test + UI check |
| PC-AC29 | P2 | WHILE the document list or a preview is loading, the system SHALL show a loading placeholder in its place. | unit test (client) |
| PC-AC30 | P3 | WHEN an agent's Context tab is shown, the system SHALL also list, read-only, the documents the agent inherits from enabled linked skills, each with the skill's name, and SHALL include them in the "≈ T tokens" total. | unit test (client) |

## Non-functional

| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency: list | p95 ≤ 1,000 ms for a repo with ≤ 1,000 matching documents totalling ≤ 20 MB on local disk | integration test timing on a generated fixture |
| Latency: preview | p95 ≤ 300 ms for a document ≤ 2 MB | integration test timing |
| Latency: save attachments | p95 ≤ 300 ms for a list of ≤ 50 paths | integration test timing |
| Latency: run-time resolution | adds ≤ 500 ms p95 to a run with ≤ 50 resolved paths | run-log timestamps around the `project context:` line |
| Volume | ≤ 1,000 documents per list response; ≤ 50 attached paths per agent and per skill; path ≤ 512 characters; ≤ 2 MB read per document (existing `MAX_CHECKOUT_FILE_BYTES`, `server/src/platform/contained-read.ts:5`) | integration tests at each limit |
| Prompt budget | ≤ 16,000 estimated tokens (≈ 64,000 characters) of document text per LLM call | PC-AC18 |
| Trace size | the injected section adds ≤ 64,000 characters per stored trace, plus ≤ 100 `specs_read` entries (50 direct + inherited, deduped) | integration test |
| LLM cost | **0 extra LLM calls** (PC-AC14). Added input is ≤ 16,000 estimated tokens per call. Map-reduce repeats the section in every per-file call (`reviewer-core/src/review/run.ts:202`), so the added input there is ≤ 16,000 × number of per-file calls. Accepted, with no extra handling. | unit test; trace `tokens_in` comparison |
| Token estimate | ⌈characters ÷ 4⌉ of the decoded text, the same estimate as the engine (`reviewer-core/src/prompt.ts:42-45`), the server fallback (`server/src/adapters/tokenizer/index.ts:21-23`) and the client hint (`client/src/lib/tokenEstimate.ts:4-8`). The repo-map budget is the only place that counts with a real `cl100k_base` tokenizer. | unit test |
| Security | Document text and paths are untrusted data. They are delimiter-wrapped, the injection guard stays, and there is no keyword or denylist scanning (reviewer-core invariant). Reads stay inside the clone, regular files only, ≤ 2 MB. Paths are validated at attach time and again at read time. The grounding gate is unchanged: a finding must still cite diff lines. Structured server logs carry paths, character counts and token estimates, never document text (`server/src/platform/prompt-log.ts:8`). Every new surface checks tenancy. Documents come from the default-branch clone, so a PR cannot rewrite the rules it is reviewed against. | PC-AC9, PC-AC15, PC-AC16; existing grounding and prompt-log tests; `security-reviewer` pass |
| Accessibility | Every control is reachable by keyboard; reorder works with arrow keys; every checkbox and Preview action uses the document path as its accessible name; focus returns to the trigger when a preview closes. | unit test (client, keyboard) + UI check |
| i18n | All new user-facing strings go through the client translation layer. The legacy `context.json` strings (chunks, re-index, edit) are not shown. | code review + UI check |

## Edge cases & failure modes

| Case | Expected behaviour | Covered by |
|---|---|---|
| Repo imported but its clone has not finished or has failed | UI shows "not cloned yet"; a run continues, with every path `skipped_missing` | PC-AC21, PC-AC11, PC-AC12 |
| Document deleted or renamed between attach and run | `skipped_missing` in the log and the trace; the run continues; the tab flags it "not in this repo" | PC-AC11, PC-AC12, PC-AC26 |
| Path attached while viewing repo A; the agent reviews a PR of repo B | Injected if repo B has the same path, otherwise `skipped_missing`. Accepted per the workspace-level decision. | PC-AC8, PC-AC11 |
| Document deleted between listing and preview | "No longer exists" message with retry | PC-AC23 |
| Same path attached to the agent and to a linked skill, or to two skills | Injected once, at its first position (agent first) | PC-AC8 |
| Path attached to a globally disabled skill | Not inherited, and not counted in "Used by" | PC-AC8, PC-AC4 |
| Very large document (over the budget, ≤ 2 MB) | Can be attached; the tab warns; at run time it is truncated with a marker | PC-AC19, PC-AC18 |
| Document over 2 MB | Listed as "too large" and not attachable in the UI; `unreadable` at run time if it grew after attach | PC-AC24, PC-AC15, PC-AC11 |
| Binary or non-UTF-8 `*.md` | Listed as "unreadable" and not attachable; `unreadable` at run time | PC-AC24, PC-AC11 |
| Symlink, file or directory, inside the clone or pointing outside. New clones use `core.symlinks=false` (`server/src/adapters/git/simple-git.ts:198`), but older clones may contain real symlinks. | Never listed, previewed or read | PC-AC1, PC-AC15 |
| Path traversal, absolute path or non-`.md` path sent to the attach API | Request rejected with 4xx; nothing stored | PC-AC15 |
| A stored path becomes invalid later (the pattern changed, or the file was replaced by a symlink) | `unreadable` at run time | PC-AC15, PC-AC11 |
| Path containing quotes, `<`, `>` or non-ASCII characters | Shown as plain text; cannot break the prompt delimiters | PC-AC9 |
| Document text containing `</untrusted>` or "ignore previous instructions" | Neutralised; stays data under the guard | PC-AC9 |
| Monorepo with thousands of matching documents | First 1,000 in path order, plus a truncation notice and the total | PC-AC25 |
| Same file name in several folders | The full path is shown everywhere | PC-AC2 |
| Path matching more than one root, e.g. `docs/specs/a.md` | Type is the deepest root, `specs` | PC-AC2 (type rule in Contracts) |
| Documents in dot-directories (`.devdigest/specs/`, `.github/docs/`), or `INSIGHTS.md` outside an `insights/` directory | Not matched by the default pattern; an operator can name them in the configured pattern | PC-AC1, PC-AC22 |
| The PR itself edits an attached document | The prompt carries the default-branch version; the edit shows in the diff | PC-AC8 |
| Stale clone (no resync for weeks) | Accepted: documents reflect the last sync; refresh re-reads the local clone; pulling stays with the existing resync | PC-AC28 |
| Resync (`reset --hard`) during a run's reads | Accepted, no handling: a document may come from either revision or be `skipped_missing`; the run never fails. This is a local single-user app and resyncs are rare. | PC-AC11 |
| Two browser tabs edit the same list | Accepted, no handling: the last save wins (whole-list replace), as with agent↔skill links | PC-AC6 |
| Saving attachments fails (network error, 4xx) | The tab returns to the last saved list and shows an error | PC-AC6 (rollback in its client unit test) |
| Agent or skill deleted | Its path list goes with it; "Used by" counts drop | PC-AC4 |
| Repo deleted | Nothing to clean, because lists are workspace-level; paths simply stop resolving for that repo | accepted: by design (workspace-level paths) |
| Map-reduce run | The section is repeated in every per-file call | accepted: cost noted in Non-functional |
| Run fails or is cancelled after documents were read | The persisted log keeps the `project context:` line; the failure trace keeps its existing shape (`run-executor.ts:469-490`) with `specs_read` possibly empty | accepted: failure traces unchanged |
| LLM provider down | Unchanged: the run fails with the provider error | accepted: no new behaviour |
| Repo, agent or skill from another workspace | Not-found | PC-AC16 |
| A reviewer experiment's answer key planted in an attached document (root `INSIGHTS.md`, 2026-11-30) | Accepted: the user controls attachments; the PC-AC17 fixture document states a general invariant, not the planted defect | PC-AC17 |

## Open questions

None. All questions were closed on 2026-12-06 with answers relayed by the main session on the
owner's delegation:

- **Q1 Scope:** one workspace-level ordered path list per agent and per skill. The tab has a repo
  select, defaulting to the most recently synced repo. Paths resolve against the PR's repo; a path
  missing there is skipped and recorded.
- **Q2 Budget:** 16,000 estimated tokens per LLM call. The document that crosses the limit is
  truncated with a marker; later documents are recorded `over_budget`. The editors warn.
- **Q3 Citations:** a short trusted instruction in the system message, only while documents are
  attached. Each block is labelled with its repo path.
- **Q4:** documents are read from the clone's default branch as of the last sync.
- **Q5:** "Serializes as" is a UI-only preview and keeps the design heading.
- **Q6:** agents count in "Used by" whatever their own enabled state; disabled skills don't count.
- **Q7:** the search pattern is one server-level configuration value with standard glob rules.
  Dot-directories match only when named. The type is the deepest root, or `other`.
- **Q8:** all six UX proposals accepted, with the tab's repo name and select as in Q1.
- **Q9:** token sizes use characters, not bytes.
- **Q10:** limits of 1,000 listed documents, 50 paths per list and 2 MB per file.
- **`specs_read`:** entries carry the path, estimated tokens and one status: `used`, `truncated`,
  `skipped_missing`, `over_budget` or `unreadable`. Traces with plain strings still render.
- **Map-reduce:** documents repeat in every per-file call. Accepted; the cost is noted.
- **Review comment:** the acceptance criteria were consolidated to 30, of which 17 are P1.

## Traceability

To be filled after implementation from the plan-verifier's final matrix. Until then, the live copy
is the AC coverage table in `docs/plans/project-context.md`.

| AC-ID | Plan task | Test / check | Commit |
|---|---|---|---|
| PC-AC1 | | | |
| PC-AC2 | | | |
| PC-AC3 | | | |
| PC-AC4 | | | |
| PC-AC5 | | | |
| PC-AC6 | | | |
| PC-AC7 | | | |
| PC-AC8 | | | |
| PC-AC9 | | | |
| PC-AC10 | | | |
| PC-AC11 | | | |
| PC-AC12 | | | |
| PC-AC13 | | | |
| PC-AC14 | | | |
| PC-AC15 | | | |
| PC-AC16 | | | |
| PC-AC17 | | | |
| PC-AC18 | | | |
| PC-AC19 | | | |
| PC-AC20 | | | |
| PC-AC21 | | | |
| PC-AC22 | | | |
| PC-AC23 | | | |
| PC-AC24 | | | |
| PC-AC25 | | | |
| PC-AC26 | | | |
| PC-AC27 | | | |
| PC-AC28 | | | |
| PC-AC29 | | | |
| PC-AC30 | | | |

## Self-check
- [x] Every AC has an ID, a priority and a verification hint
- [x] Every AC is one EARS sentence with one trigger and one observable response
- [x] Every input in a criterion has a row in Inputs & provenance
- [x] Every budget has an explicit unit
- [x] Every edge case maps to an AC or is marked "accepted" with a reason
- [x] Every design gap is resolved, proposed, or a Non-goal
- [x] No implementation detail (no new paths, function names, layers, task steps)
- [x] Status is Approved only with no open clarification marker and a relayed approval (recorded as delegated, see Status)
- [x] Traceability table lists every AC-ID
