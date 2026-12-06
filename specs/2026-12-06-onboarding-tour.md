# Spec: Onboarding Tour — per-repo five-part tour from repo facts plus one model call

| Field | Value |
|---|---|
| Status | Approved 2026-12-06 by the main session on the owner's delegation (owner did not review line by line) |
| Owner | Product owner (decisions relayed by the main session) |
| Date | 2026-12-06 · updated 2026-12-06 |
| Packages | server · client · shared contracts (`@devdigest/shared`: server source + client manual copy; reviewer-core only re-typechecks because it compiles the shared contracts) |
| Related | Precedent for the single structured call, validation, cache and log line: `specs/2026-12-06-pr-brief.md`. Index it reads: `server/src/modules/repo-intel/README.md`. Plan (to be written): `docs/plans/onboarding-tour.md`. Design: `specs/assets/onboarding/tour-top.png`, `specs/assets/onboarding/tour-bottom.png`. Prior art built on other decisions: branch `upstream/full-functionality` (`plans/10-onboarding-generator.md`, `server/src/modules/onboarding/*`, `client/src/app/repos/[repoId]/tour/*`). |
| AC prefix | OG |

## Problem & goals

A developer who joins an unfamiliar repository spends their first days finding out how it is put
together, which files matter, how to start it and what to read first. DevDigest already holds most of
the answer for every imported repo: the repo-intel index ranks every file by PageRank, knows the
import chains, the HTTP endpoints and the crons, and the clone holds the manifests, scripts and
README. Nothing turns those facts into a guided first-day tour.

The Onboarding Tour is a per-repo page with five parts:

1. **Architecture overview**: a short narrative of how the system is put together, plus a Mermaid
   diagram of the main components and data flow.
2. **Critical paths**: the few files that matter most, each as `path — why it matters`, with Open.
3. **How to run locally**: numbered shell commands with a copy button (install, env, infra, dev server).
4. **Guided reading path**: an ordered list of files to read first, in rank order, each with one line
   on why.
5. **First tasks**: 3–5 concrete starter tasks for a newcomer, each tied to files.

The server first gathers **deterministic facts** without a model. One **structured model call** (the
`onboarding` feature model) then turns them into the five sections. The model sees facts only (paths,
signatures, scripts, a short README excerpt), never whole files.

Goals (observable):

1. A user picks "Onboarding Tour" in the WORKSPACE nav, generates the tour for the active repo and
   reads the five sections.
2. Every file path the tour shows or links, and every run command it offers, comes from the facts.
   The model cannot invent either.
3. The reading-path order is the index's rank order, so the same index always gives the same order.
4. Reopening the page shows the stored tour at once, with no model call. A tour built at an older
   indexed SHA is marked stale.
5. When the index, the clone or the model is not usable, the page still shows an honest skeleton built
   from the facts and names the reason. It never shows an empty page or a made-up narrative.
6. Each generation shows up as exactly one `onboarding.llm` log line, so the number of calls (1) and
   the cost can be checked in the logs.

## Non-goals

- **Share link.** The "Share link" button in `specs/assets/onboarding/tour-top.png` is not built.
- **Per-user progress tracking, editing the tour, multi-repo tours.**
- **Automatic generation.** No tour is generated on import, on index completion or on page open.
  Generation happens only on Generate or Regenerate (same rule as PR Brief).
- **Rebuilding the index or the clone during generation.** Generation reads what is stored. The user
  resyncs through the existing Resync action.
- **Computing hotness.** The index stores `rank = pagerank × (1 + hotness)` with `hotness = 0` today
  ("Option B", shallow clone: `server/src/modules/repo-intel/pipeline/rank.ts:4-6`,
  `server/src/db/schema/repo-intel.ts:113-114`). The reading path uses the stored rank as it is.
- **Validating narrative text.** Paths named inside the architecture narrative and inside diagram
  node labels are not checked. They are not links. Only links, reading-path rows, critical-path rows,
  first-task files and run commands are validated.
- **Run commands for ecosystems other than npm/pnpm/yarn/bun, Docker Compose and Make.** Python, Go
  and other manifests feed the stack facts only. Shell scripts such as `./scripts/dev.sh` are not an
  allowed command source (the owner's script sources are package.json scripts, Compose services and
  Makefile targets).
- **Tour history.** One stored tour per repo. A new tour replaces it (with the rule in OG-AC11).
- **Schema change.** The `onboarding (repo_id, json, generated_at)` table stays as it is
  (`server/src/db/schema/context.ts:120-126`). The indexed SHA lives inside the JSON.
- **MCP tool, e2e flow, other UI languages.** No MCP exposure. The hermetic e2e stack has no model
  key, so no new e2e flow is required. Tour text is English only.

## Users & flows

**Actor:** a developer in the DevDigest studio with a repo selected in the repo switcher.

Happy path:

1. The user picks **Onboarding Tour** in the WORKSPACE nav (between Pull Requests and Project
   Context). The repo's tour page opens. It is repo-scoped, bookmarkable and separate from the Add
   repository screen at `/onboarding`.
2. The page reads the stored tour state. This never calls the model.
3. No tour is stored yet. The page shows the header and a **Generate onboarding tour** action.
4. The user clicks Generate. Controls disable and a generating indicator appears. The server gathers
   the facts, trims them to the budget, sends one structured model request, validates the answer
   against the facts, stores the tour with the indexed SHA, logs one `onboarding.llm` line and returns
   the tour.
5. The page shows "Onboarding for <repo name>", "Generated from index of N files · last refreshed
   <relative time>", **Regenerate**, the "On this page" nav and the five sections.
6. The user copies run commands, opens critical files on GitHub and reads the reading path in order.
7. Later the repo is resynced and the index moves to a newer SHA. The header shows a stale marker. The
   user clicks Regenerate and the new tour replaces the old one.

```mermaid
stateDiagram-v2
  [*] --> Loading
  Loading --> LoadError : GET fails
  LoadError --> Loading : Retry
  Loading --> Empty : no stored tour
  Loading --> Shown : stored tour
  Empty --> Generating : Generate
  Shown --> Generating : Regenerate
  Generating --> Shown : new tour stored
  Generating --> ShownWithNotice : skeleton result, model tour kept
  Generating --> GenerateError : 404, 429 or 5xx
  ShownWithNotice --> Generating : Retry
  GenerateError --> Generating : Retry
```

What each state shows:

- **Loading**: a skeleton placeholder.
- **LoadError**: an inline alert with Retry.
- **Empty**: the header and Generate onboarding tour, with one line naming the five sections (OG-AC2).
- **Generating**: disabled controls and a generating indicator (OG-AC18).
- **Shown**: a stored tour (OG-AC3). It is either model-written, or a **skeleton** with a status line
  that names the reason (OG-AC10). Either kind can also be **stale** (OG-AC12).
- **ShownWithNotice**: the kept model-written tour plus an inline notice naming why the new attempt
  fell back, with Retry (OG-AC11).
- **GenerateError**: an inline error with Retry. Any shown tour stays visible.

## Design sources & gaps found

| Source | What it shows |
|---|---|
| `specs/assets/onboarding/tour-top.png` | Breadcrumb `acme/payments-api › Onboarding Tour`. WORKSPACE nav: Pull Requests (7), **Onboarding Tour** (active), Project Context. "ON THIS PAGE" nav with the five section names. Header "Onboarding for payments-api" (repo name in accent), "Generated from index of 12,450 files · last refreshed 2h ago", **Regenerate** and **Share link** buttons. Collapsible section cards with chevrons. Architecture overview: a narrative with inline code chips (`src/server.ts`, `src/api/*`, `db`) and a flowchart `client → server.ts → middleware → redis`, `middleware → api/public/* → postgres`. Critical paths: four rows `path — why`, each with Open. How to run locally starts. |
| `specs/assets/onboarding/tour-bottom.png` | How to run locally: numbered rows `pnpm install`, `cp .env.example .env # add OPENAI + STRIPE keys`, `docker compose up -d postgres redis`, `pnpm dev # http://localhost:3000`, each with a copy icon. Guided reading path: numbered rows with a path and a muted why line. First tasks is not shown. |
| Owner requirements (relayed) | The five parts, the deterministic facts, rank ordering, one structured call, the 6 000-token input budget, no invented paths or commands, honest degradation, fact caps, the per-repo cache with the indexed SHA, the `onboarding.llm` log line, safe rendering, non-goals, and the demo on `ai-agentic-engineering-neo/dev-digest`. |
| `server/src/vendor/shared/contracts/knowledge.ts:28-47` | `Onboarding { sections: OnboardingSection { kind: string, title, body (markdown), diagram (mermaid) nullish, links { label, path }[] }[] }`. The server and client copies match. No reader outside `vendor/shared` today. |
| `server/src/vendor/shared/contracts/platform.ts:44-50` | Feature model `onboarding`, label "Onboarding Tour", default `openrouter` / `deepseek/deepseek-v4-flash` (priced $0.14 in, $0.28 out per 1M tokens: `server/src/adapters/llm/pricing.ts:31`). |
| `server/src/db/schema/context.ts:120-126` | `onboarding (repo_id PK → repos ON DELETE CASCADE, json jsonb NOT NULL, generated_at timestamptz)`. Unused today. |
| `server/src/modules/repo-intel/types.ts:155-185` | The facade: `getIndexState`, `getRepoMap`, `getFileRank`, `getSymbolsInFiles`, `getTopFilesByRank(n, { exclude })`, `getCriticalPaths()` returning `string[][]`. |
| `server/src/modules/brief/*`, `specs/2026-12-06-pr-brief.md` | The precedent: one structured request with at most one schema re-ask, ⌈chars ÷ 4⌉ estimator, deterministic trim steps, path normalisation, a cache keyed by SHA inside the JSON, one log line with structure only, the previous result kept on failure, a 10 per minute POST rate limit. |
| `client/src/components/DocMarkdown/DocMarkdown.tsx` | The hardened markdown renderer for untrusted text: raw HTML stays text, links limited to http(s), mailto and relative (not `//host`), images shown as inert text. |
| `client/src/components/mermaid-diagram/MermaidDiagram.tsx`, `client/package.json:19` | A Mermaid renderer exists (`mermaid` ^11.17.2, `securityLevel: "strict"`, parse before render). It renders **nothing** for invalid input (lines 29-31, 41-43, 60). No screen uses it today. |
| `client/messages/en/onboarding.json` | An `onboarding` message namespace with title, regenerate, generate and loadError keys. Its `generate.body` names five different sections. |
| Live product (read-only, 2026-12-06) | `ai-agentic-engineering-neo/dev-digest`: index `full`, 320 files, indexed at `92268dc` on 2026-11-22. The clone has no root `package.json`; `server/` and `client/` have `pnpm-lock.yaml`, `reviewer-core/` and `e2e/` have `package-lock.json`, and `server/` and `client/` have `.env.example`; `docker-compose.yml` is at the root. `acme/payments-api` (seed): no clone, index `degraded` / `no_data`. |

Gaps the design does not cover, and how each is closed:

- **G1. Route and nav collision.** `/onboarding` is the Add repository screen
  (`client/src/app/onboarding/page.tsx:1-9`, e2e flow `06-onboarding`). The shell marks any path that
  contains `/onboarding` as the "onboarding-tour" nav key (`client/src/components/app-shell/helpers.ts:32`).
  The WORKSPACE nav has no Onboarding Tour item (`client/src/vendor/ui/nav.ts:21-37`). → resolved by
  OG-AC1: the tour page is repo-scoped and distinct from `/onboarding`, and the item is highlighted only
  on the tour page (edge case "Add repository screen").
- **G2. Empty, generating, error, stale and skeleton states are not designed.** → resolved by OG-AC2,
  OG-AC10, OG-AC11, OG-AC12 and OG-AC18.
- **G3. "last refreshed" and "N files" are ambiguous** (tour time or index time). → resolved (lightest
  default, values the tour already holds): N is the files-indexed count recorded at generation, and
  "last refreshed" is the tour's `generated_at`. OG-AC3.
- **G4. Critical paths are chains, the design shows single files.** `getCriticalPaths` returns import
  chains seeded from the top 5 ranked files, each at most 3 files long
  (`server/src/modules/repo-intel/service.ts:648-687`, `BFS_DEPTH = 2` in `constants.ts:50`). →
  resolved (lightest default): the rows are the distinct files of at most 3 chains, in chain order.
  OG-AC7.
- **G5. "Open" has no target.** The app has no file viewer. → resolved (lightest default): Open goes to
  the file on GitHub at the tour's indexed SHA in a new tab, with the existing link builder
  (`client/src/lib/github-urls.ts:24-36`). OG-AC7.
- **G6. The index facade has no repo-wide read for endpoints, crons or the indexed path set.**
  Endpoints and crons are reachable only per changed file through blast
  (`server/src/modules/repo-intel/types.ts:83-97`). Structure counts need the indexed paths. → the
  plan adds read-only access to what the index already stores. No new indexing. Contracts → Model
  input.
- **G7. No rule for "generated" files.** The rank filter drops tests, configs, `.d.ts`, migrations and
  fixtures (`service.ts:698-718`). Build-output folders are never indexed (`constants.ts:17-26`). Other
  generated files (`*.generated.*`, `__generated__/`) have no rule. → resolved by OG-AC6.
- **G8. The index covers only JS/TS files** (`SUPPORTED_EXT`, `constants.ts:14`), so a Python or Go
  repo has no ranked files. → resolved: no ranked files counts as `index_missing`, and the tour is a
  skeleton (OG-AC10).
- **G9. Multi-package repos without a root manifest.** In the demo repo, `pnpm install` at the root
  fails. → resolved: each run step carries its package directory, and the copied text runs the
  command there. OG-AC9, OG-AC17.
- **G10. The design's env step needs a fact the owner's list lacks.** → resolved (lightest default): the
  facts record the **presence** of `.env.example`, `.env.sample` or `.env.template` (path only; the file
  is never read), and `cp <example> .env` is an allowed form. OG-AC9.
- **G11. Inline comments in commands are model text** (`# add OPENAI + STRIPE keys`). → resolved: a step
  has a separate note that is shown but never copied. OG-AC17.
- **G12. An invalid Mermaid diagram disappears silently.** → resolved: the source is shown as a plain
  code block when it does not render, following the owner's "else as a code block" rule. OG-AC16.
- **G13. The existing prompt template does not fit.** `server/src/prompts/onboarding.system.md` asks for
  other section kinds (`routes_and_apis`) and "key-file excerpts". → resolved by OG-AC5 and OG-AC13. The
  sections and the facts-only rule of this spec apply.
- **G14. Outdated copy.** `client/messages/en/onboarding.json` `generate.body` lists "overview,
  architecture, key modules, getting started, and conventions & gotchas". → Non-functional · i18n.
- **G15. A failed regeneration could destroy a good tour.** → resolved by OG-AC11, mirroring PR Brief
  (PB-AC19, PB-AC20: the previous result stays on failure).
- **G16. One parse error makes an index `partial`** (`server/src/modules/repo-intel/pipeline/full.ts:253-254`).
  By the owner's decision a partial index gives a skeleton with "Index incomplete — Resync". → accepted
  consequence. Resync is the remedy (OG-AC10).
- **G17. First tasks layout is not in the screenshots.** → resolved: each task shows a title, a
  one-paragraph detail and its file links. OG-AC3, OG-AC8.
- **G18. Very large repos.** The index holds at most 5 000 files (`constants.ts:41`), so the header
  shows the indexed count, not the repo size (the design's "12,450" is mock data). → accepted: the
  header says "index of N files", which is accurate.

## Inputs & provenance

| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| Repo identity: owner, name, full name, default branch, clone presence | Repos module (`repos` row) | Import | trusted | Repo not in the workspace → 404 (OG-AC20). No clone → skeleton `clone_missing` (OG-AC10) |
| Index state: status, files indexed, last indexed SHA, degraded reason | repo-intel `getIndexState` (always answers; synthesises `degraded` / `no_data` when absent) | Index or resync job; read at GET and POST | trusted (computed) | Absent or flag off → `index_missing`. `partial`, `failed`, `degraded` → `index_incomplete` (OG-AC10) |
| Ranked files: path, rank | repo-intel `file_rank` through the top-files-by-rank read, with the exclusion classes of OG-AC6 | Index time | Paths are untrusted (repo content) | None → `index_missing` (OG-AC10) |
| Critical-path chains | repo-intel critical-path read over `file_edges` and `file_rank` | Index time | untrusted paths | No edges → section shows an empty note; facts omit it |
| Exported signatures of the ranked files | repo-intel symbols (signatures cut to 120 chars at parse time, `constants.ts:53`) | Index time | untrusted | None → files sent without signatures |
| Endpoints and crons with their declaring file | repo-intel `file_facts` (G6). Real data has template strings such as `POST /findings/:id/${action}` | Index time | untrusted | None → S7 omitted |
| Structure: top-level directories and packages with indexed-file counts | Derived from the indexed path set and the manifest locations | Generation time | Paths are untrusted | Empty index → skeleton (OG-AC10) |
| Manifests: path, kind, declared dependency names | Targeted reads in the default-branch clone: `package.json`, `pyproject.toml`, `go.mod` (and the like) at the repo root and in directories that hold indexed files or are their ancestors; containment-checked like the existing clone reader (`service.ts:739-742`); no other walk of the clone | Generation time | untrusted | None → stack facts say "no manifest found" |
| Lockfile presence (path only; never read) | Same targeted checks | Generation time | trusted (existence) | None → package manager unknown; only `npm run` forms allowed for that root |
| Scripts: package.json `scripts` (name, command), Compose services (names), Makefile targets (names) | Same targeted reads | Generation time | untrusted | None → S8 lists none; run section shows its empty note |
| Env example presence (path only; never read) | Same targeted checks (G10) | Generation time | trusted (existence) | None → no `cp` form allowed |
| README first section | Root `README*` of the clone, from the start to the second level-1 or level-2 heading | Generation time | untrusted | None → S9 omitted |
| `onboarding` provider and model | Settings feature-model override, else the registry default `openrouter` / `deepseek/deepseek-v4-flash` (`server/src/modules/settings/feature-models.ts:51-57`) | Generation time | trusted | — |
| Provider API key | Container secrets (`server/.env`) | Generation time | secret, never logged | Absent → skeleton `model_not_configured`, no model request (OG-AC10) |
| Model answer | LLM provider, one structured request | Generation time | **untrusted** | Provider error or timeout → `model_failed`; still invalid after one re-ask → `model_invalid_output` (OG-AC10) |
| Stored tour, including model text | This feature (`onboarding.json`) | Last generation | Own data holding untrusted text | None, or JSON that does not parse as the current contract → empty state (OG-AC2) |
| Current indexed SHA for the stale check | repo-intel `getIndexState` | GET and POST | trusted | Empty → the tour is not marked stale |

## Contracts (shape level)

Every change lands in `server/src/vendor/shared/contracts/knowledge.ts` and is mirrored byte for byte
into `client/src/vendor/shared/contracts/knowledge.ts` (OG-AC19). No code reads the `Onboarding`
shapes today, so changing them breaks no existing caller.

```
OnboardingSectionKind — NEW
  'architecture' | 'critical_paths' | 'run_locally' | 'reading_path' | 'first_tasks'

OnboardingLink — CHANGED
  { label: string, path: string (validated repo-relative file path),
    note: string ≤ 160 chars | null      NEW: the "why" line }

OnboardingRunStep — NEW
  { command: string (one line, an allowed form below),
    cwd: string ('.' or a repo-relative package directory),
    note: string ≤ 120 chars | null (shown, never copied) }

OnboardingTask — NEW
  { title: string 1..120 chars, detail: string ≤ 400 chars,
    files: string[] 1..5 (validated repo-relative file paths) }

OnboardingSection — CHANGED
  { kind: OnboardingSectionKind          CHANGED (was string)
    title: string                        fixed English title per kind
    body: string                         markdown; architecture only, else ""
    diagram: string ≤ 4 000 chars | null mermaid; architecture only
    links: OnboardingLink[]              critical_paths and reading_path rows in display order; else []
    steps: OnboardingRunStep[]           NEW; run_locally only, else []
    tasks: OnboardingTask[]              NEW; first_tasks only, else [] }

Onboarding — shape UNCHANGED
  { sections: OnboardingSection[] }      exactly 5, in the kind order above

OnboardingSkeletonReason — NEW
  'clone_missing' | 'index_missing' | 'index_incomplete' | 'model_not_configured'
  | 'model_failed' | 'model_invalid_output' | 'input_over_budget'

OnboardingTour — NEW (the stored JSON) = Onboarding plus
  { indexed_sha: string | null, files_indexed: int ≥ 0, generated_at: ISO-8601 string,
    mode: 'model' | 'skeleton',
    skeleton_reason: OnboardingSkeletonReason | null   (non-null iff mode = 'skeleton'),
    provider: Provider | null, model: string | null    (null iff mode = 'skeleton') }

OnboardingTourState — NEW
  { repo_id: string, current_indexed_sha: string | null,
    stale: boolean    (current_indexed_sha non-empty and tour.indexed_sha != current_indexed_sha),
    tour: OnboardingTour | null,
    not_replaced_reason: OnboardingSkeletonReason | null
      (POST only: this attempt fell back to a skeleton and the stored model tour was kept; else null) }

Model answer (server side only; checked inside the structured request)
  { architecture: { body: string ≥ 1 char, diagram: string | null },
    critical_paths: { path, why }[], reading_path: { path, why }[],
    run_locally: { command, cwd, note | null }[],
    first_tasks: { title, detail, files: string[] }[] }
  Lenient on counts and lengths. Validation (OG-AC8, OG-AC9) and caps (Non-functional · Payload) apply
  after the schema check, as in PR Brief: normalise and cut, never re-ask for them.
```

**Endpoints and their failure contract.** Both endpoints are scoped to the caller's workspace.

| Call | 200 body | Failure | Model request? | Stored tour after the call |
|---|---|---|---|---|
| `GET /repos/:id/onboarding` | `OnboardingTourState` with `not_replaced_reason: null` | 404 `not_found` | never | unchanged |
| `POST /repos/:id/onboarding` | `OnboardingTourState` with `stale: false` for a new tour | 404 `not_found` · 429 (rate limit) · 500 (the tour could not be stored) | 1 when the clone, a `full` index and a key exist (plus at most one schema re-ask); otherwise 0 | Replaced by the new tour, except that a skeleton never replaces a stored model tour (OG-AC11) |

**Skeleton reasons, by precedence** (the first that applies is recorded):

| Reason | Condition | Status line | Action |
|---|---|---|---|
| `clone_missing` | the repo has no clone on disk | Generated without the model: the repository clone is missing | — |
| `index_missing` | no index row, the repo-intel flag is off, or no ranked file | Index incomplete — Resync | Resync |
| `index_incomplete` | index status `partial`, `failed` or `degraded` | Index incomplete — Resync | Resync |
| `model_not_configured` | no API key for the resolved provider | Generated without the model: no API key for <provider> | Link to Settings → Feature Models |
| `input_over_budget` | the input still exceeds the budget after T4 (unreachable with the caps) | Generated without the model: facts exceed the input budget | — |
| `model_failed` | provider error or timeout after transport retries | Generated without the model: the model request failed | Retry |
| `model_invalid_output` | the answer is still invalid after one schema re-ask | Generated without the model: the model returned an invalid answer | Retry |

**Skeleton content** (deterministic, no model text):

- **Architecture overview:** the stack (manifests with package manager and languages) and the
  structure (top-level directories and packages with indexed-file counts). No narrative and no diagram.
- **Critical paths:** the rows of OG-AC7 without why lines.
- **How to run locally:** the allowed commands in a fixed order (install, env, Compose, then `dev` and
  `start` scripts), by package directory in byte order, at most 10.
- **Guided reading path:** the rows of OG-AC6 without why lines.
- **First tasks:** a note that first tasks are written by the model, with the reason.

**Model input: sections, fixed order, caps and trimming (OG-AC13).** The estimator is ⌈total characters
of all request messages (system + user) ÷ 4⌉, the same as PR Brief. **Budget:** ≤ 6 000 estimated
tokens for the first attempt. The single allowed re-ask appends the rejected answer and a correction,
and that addition is not counted. For the same index and clone state, the facts are byte-identical.

| # | Section | Always-on cap | Trimmed by |
|---|---|---|---|
| S1 | Instructions and output schema description (trusted) | fixed text | never |
| S2 | Repo header: full name, default branch, indexed SHA, index status, files indexed | — | never |
| S3 | Stack: each manifest (path, kind, package manager from lockfile presence, declared dependency names) | ≤ 10 manifests, ≤ 25 dependency names each | T2 |
| S4 | Structure: top-level directories and packages with indexed-file counts | ≤ 20 directories, ≤ 10 packages | never |
| S5 | Ranked files, descending rank (ties: path byte order), with exported signatures | ≤ 15 files, ≤ 5 signatures per file, ≤ 120 chars each | T1 (signatures only) |
| S6 | Critical paths as `a → b → c` | ≤ 3 chains | never |
| S7 | Endpoints, then crons, each with its declaring file, ordered by that file's rank and then path | ≤ 30 endpoints, ≤ 10 crons | T3 |
| S8 | Run facts: package.json scripts (directory, name, command ≤ 200 chars), Compose services, Makefile targets, env example paths, lockfile paths | ≤ 20 script entries in total, chosen in a fixed, documented order | never |
| S9 | README first section | ≤ 2 000 chars | T4 |

When the estimate exceeds 6 000, apply these steps in order. Stop as soon as the input fits.

- **T1.** Remove signatures, starting with the lowest-ranked file.
- **T2.** Remove dependency names, starting with the last manifest.
- **T3.** Remove crons, then endpoints from the end of their order.
- **T4.** Cut the README section from the end with a visible "[truncated]" marker. If there is no room,
  remove it.
- **Guard.** Still over budget → skeleton `input_over_budget` with no model request. With the caps
  above, the never-trimmed sections stay under about 3 500 estimated tokens, so this cannot happen in
  practice.

Every untrusted section (S2 repo name, S3–S9) reaches the model only inside delimited untrusted blocks
under the existing injection guard. This is the same mechanism intent and PR Brief use.

**Path validation (OG-AC8).** The *known paths* are the repo-relative **file** paths that appear in the
facts as sent to the model, after trimming: S3 manifest paths, S5 ranked files, S6 chain files, S7
declaring files, S8 manifest, Compose, Makefile, env example and lockfile paths. A model path is
normalised as in PR Brief: trim whitespace and surrounding backticks or quotes; turn `\` into `/`;
strip one leading `./` or `/`; drop a trailing `:<n>` or `:<n>-<m>`; an empty path or one with a `..`
segment matches nothing; then look for an exact, case-sensitive match. The stored path is the matched
known path. Then:

- A reading-path or critical-path **why** whose path is not a row of that section is dropped. The rows
  themselves are deterministic; the model cannot add, remove or reorder them. A duplicate keeps the
  first why.
- A **first-task file** that is not a known path is removed. A task left with no file is removed. At
  most 5 tasks are kept, in model order. If fewer than 3 remain, the survivors are shown and none is
  made up.

**Allowed command forms (OG-AC9).** Built from the S8 facts. A step is kept only if its `cwd` is the
directory of the fact that allows it (`.` for the repo root) and its command, after collapsing runs of
whitespace, equals one of these forms exactly. A command with any other text, such as `;`, `&&`, `|`,
`$`, backticks, redirection or a second line, matches nothing.

| Form | Allowed when |
|---|---|
| `pnpm install`, `yarn install`, `yarn`, `bun install`, `npm install`, `npm ci` | that package manager's lockfile exists in `cwd` |
| `<pm> run <script>`; for pnpm, yarn and bun also `<pm> <script>`; `npm start` and `npm test` for those script names | `<script>` is a key of `scripts` in `cwd`'s package.json. `<pm>` is the lockfile's manager in `cwd`, or `npm` when there is no lockfile |
| `docker compose up`, `docker compose up -d`, each optionally followed by service names | a Compose file (`docker-compose.yml`, `docker-compose.yaml`, `compose.yml`, `compose.yaml`) exists in `cwd` and every name is one of its services |
| `make <target>` | `<target>` is a target of the Makefile in `cwd` |
| `cp <example> .env` | `<example>` is an env example file present in `cwd` |

At most 10 steps are kept, in model order. Duplicate steps keep the first.

**Observability (OG-AC15).** Every POST that reaches generation emits exactly one structured log line:

- `event: "onboarding.llm"`, `correlationId`, `repoId`, `indexedSha`;
- `mode` (`model` or `skeleton`), `skeletonReason` (or null), `replaced` (whether the stored tour was
  replaced);
- `calls`: 1 when a model request was sent, else 0; `reasks`: 0 or 1;
- `provider`, `model`, `estInputTokens`, `tokensIn`, `tokensOut`, `costUsd` (null when unknown, never
  coerced to 0), `durationMs`, `factsMs`;
- `trimSteps`, and counts of dropped why lines, links, tasks and steps.

The line carries structure only: no prompt, fact, README, script or answer text. Transport retries
inside the provider client are not counted as calls.

**Service communication (generation):**

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Tour page
  participant API as Onboarding endpoints
  participant ST as Tour store
  participant RI as Repo index
  participant CL as Repo clone
  participant SE as Settings onboarding model
  participant LLM as LLM provider
  U->>UI: open Onboarding Tour
  UI->>API: GET tour state
  API->>ST: read stored tour
  API->>RI: current indexed SHA
  API-->>UI: tour state, no model call
  U->>UI: Generate or Regenerate
  UI->>API: POST
  API->>RI: index state, ranked files, chains, signatures, endpoints, crons, paths
  API->>CL: targeted reads of manifests, scripts, README, file presence
  API->>SE: resolve provider and model
  Note over API: assemble S1 to S9, trim to 6000 est. tokens
  API->>LLM: ONE structured request, at most one re-ask
  LLM-->>API: answer
  Note over API: validate paths and commands, apply caps, log onboarding.llm
  API->>ST: store tour with indexed SHA
  API-->>UI: tour state
```

Failure at each hop:

- **Repo not in the workspace:** 404.
- **No clone:** skeleton `clone_missing`; the index facts are still used if present.
- **Index absent, off, partial, failed or degraded:** skeleton with the index reason; the facts that do
  exist are used.
- **One clone read fails** (missing file, too large, outside the clone): that fact is omitted, and
  generation continues.
- **Settings or key missing:** skeleton `model_not_configured`, with no model request.
- **Model request fails or the answer stays invalid:** skeleton `model_failed` or `model_invalid_output`.
- **Store write fails:** 500, and the previous tour stays.

## Acceptance criteria

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| OG-AC1 | P2 | WHEN the user activates "Onboarding Tour" in the WORKSPACE nav (placed between Pull Requests and Project Context), the system SHALL open the active repo's tour page with only that nav item highlighted. | client unit test of the active-key mapping (tour page → Onboarding Tour; Add repository screen `/onboarding` → not Onboarding Tour) + nav test; UI check; e2e flow `06-onboarding` still passes |
| OG-AC2 | P1 | WHEN the user opens the tour page of a repo with no stored tour, the system SHALL show the header with a Generate onboarding tour action and one line naming the five sections. | client component test (`tour: null`) + UI check on a never-generated repo |
| OG-AC3 | P1 | WHEN the user opens the tour page of a repo with a stored tour, the system SHALL show "Onboarding for <repo name>", "Generated from index of N files · last refreshed <relative time of generated_at>", Regenerate, an "On this page" nav whose links scroll to the sections, and the five collapsible sections in the order Architecture overview, Critical paths, How to run locally, Guided reading path, First tasks. | client component test (model tour, skeleton tour) + UI check against `specs/assets/onboarding/tour-top.png` and `tour-bottom.png` |
| OG-AC4 | P1 | WHEN the tour page is opened or reloaded, the system SHALL serve the stored tour state without sending any model request. | integration test: GET → 0 requests on the mock LLM; UI check after a reload |
| OG-AC5 | P1 | WHEN the user activates Generate or Regenerate and the clone, a `full` index and the provider key are available, the system SHALL send exactly one structured request (with at most one schema re-ask) to the provider and model resolved for the workspace's `onboarding` feature model, then store the resulting tour in place of the previous one and show it without a page reload. | integration test with a Settings override: mock LLM counter = 1 per POST, record holds provider and model, second POST replaces `generated_at`; client component test |
| OG-AC6 | P1 | The system SHALL list as the Guided reading path the index's top-ranked files (at most 15; tests, configs, generated files, declaration files, fixtures and migrations excluded), numbered in descending rank order with ties broken by path byte order, each with its why line when one survived validation. | unit test on a ranked fixture with test, config, `*.generated.*`, `__generated__/` and tied entries; identical order across runs |
| OG-AC7 | P2 | The system SHALL show as Critical paths the distinct files of at most 3 index critical-path chains in chain order, each row with its path, its why line when one survived validation, and an Open link to that file on GitHub at the tour's indexed SHA in a new tab. | unit test (overlapping chains, no edges) + client component test of the link URL |
| OG-AC8 | P1 | WHEN the model's answer has passed schema validation, the system SHALL remove before storing every why line, link and first-task file whose normalised path fails the path validation in Contracts, and every first task left without a file. | unit test with invented, `./`, `/`, backslash, `:line`, `..`, wrong-case and trimmed-away paths; a task with only invented files |
| OG-AC9 | P1 | WHEN the model's answer has passed schema validation, the system SHALL remove before storing every run step whose command and working directory do not match an allowed command form in Contracts. | unit test: unknown script, wrong directory, missing lockfile, unknown Compose service, `;`/`&&`/`$()` injection, multi-line command, `cp .env.example .env` with and without the example present |
| OG-AC10 | P1 | IF the clone is missing, the index is missing, partial, failed or degraded, the model is not configured, or the model request fails or stays invalid after one re-ask, THEN the system SHALL store and show a deterministic skeleton built from the available facts, with a status line naming the reason (and Resync for index reasons, a Settings link for a missing key). | integration tests per reason (`acme/payments-api`-like repo without clone, `no_data`, `partial`, key absent, failing mock, invalid answer twice) + client component test of each status line |
| OG-AC11 | P2 | IF a generation ends in a skeleton while a model-written tour is stored for the repo, THEN the system SHALL keep the stored tour and show an inline notice naming the reason, with Retry. | integration test: model tour stored, failing mock → record unchanged, `not_replaced_reason` set; client component test |
| OG-AC12 | P2 | WHILE the stored tour's indexed SHA differs from the repo's current indexed SHA, the system SHALL show a stale marker in the header naming both short SHAs. | integration test (GET returns `stale: true` after the index SHA changes) + client component test |
| OG-AC13 | P1 | The system SHALL build the first-attempt model input only from the capped facts S1–S9 in Contracts, with no whole-file content, at or below 6 000 estimated tokens, trimming in the order T1 → T4 when it is larger. | unit tests: oversized fixture (15 files × 5 long signatures, 10 manifests × 25 dependencies, 30 endpoints, 10 crons, 2 000-char README); a sentinel string placed in a source file body never appears in the input; byte-identical input for shuffled fact order |
| OG-AC14 | P2 | The system SHALL pass every untrusted fact (repo name, paths, signatures, endpoint and cron strings, dependency names, script commands, Compose and Makefile names, README text) to the model only inside delimited untrusted blocks under the existing injection guard. | unit test: a README and a script containing a closing untrusted tag and "ignore previous instructions" stay inside their blocks |
| OG-AC15 | P1 | WHEN a generation finishes, the system SHALL emit exactly one `onboarding.llm` log line with the fields in Contracts → Observability and no prompt, fact, README, script or answer text. | integration test with a capturing logger: one line per POST, `calls` 1 on the model path and 0 on a skeleton-without-call path, `reasks` ≤ 1; demo log check (Delivery D4) |
| OG-AC16 | P2 | WHEN a section with model text is shown, the system SHALL render its markdown through the app's hardened markdown renderer and its diagram as a Mermaid diagram, showing the diagram source as a plain code block when it does not render. | client component tests: body with raw HTML, `javascript:` and `//host` links and an image stays inert; valid diagram renders an SVG; invalid diagram shows a code block |
| OG-AC17 | P2 | WHEN the user activates the copy button of a run step, the system SHALL copy that step's command, prefixed with `cd <dir> && ` when its directory is not the repo root and without its note, and confirm "Copied". | client component test with a mocked clipboard (root step, `server` step, step with a note) |
| OG-AC18 | P2 | WHILE a generation is in progress, the system SHALL disable Generate and Regenerate and show a generating indicator in the tour area. | client component test (pending mutation) |
| OG-AC19 | P2 | The system SHALL validate every 200 response of the onboarding endpoints against the shared `OnboardingTourState` contract, kept identical in the server and client copies. | command: `diff server/src/vendor/shared/contracts/knowledge.ts client/src/vendor/shared/contracts/knowledge.ts` prints nothing; server, client and reviewer-core typecheck; integration test with route response validation |
| OG-AC20 | P2 | IF the repo does not belong to the caller's workspace, THEN both onboarding endpoints SHALL answer 404 `not_found` without reading facts or calling the model. | integration test |

## Delivery checks

These are process checks the plan-verifier confirms before merge. They are not acceptance criteria.

| Check | How it is confirmed |
|---|---|
| D1. This spec was written by the spec-creator agent. The plan `docs/plans/onboarding-tour.md` was written by the implementation-planner agent, and its tasks reference OG-AC IDs. | `ls` both files; `grep -c 'OG-AC' docs/plans/onboarding-tour.md` > 0; the plan header names its author agent |
| D2. The spec and the plan were committed before the first commit that changes `server/` or `client/` code for this feature. | `git log --reverse --format='%h %ad %s' -- specs/2026-12-06-onboarding-tour.md docs/plans/onboarding-tour.md server client` |
| D3. The plan-verifier report shows every P1 and P2 OG-AC closed, each with a test or check and a commit. | plan-verifier final matrix |
| D4. Demo: on `ai-agentic-engineering-neo/dev-digest`, generate the tour, read the five sections, and find exactly one `onboarding.llm` line for that POST with `calls: 1` and its `costUsd`. | API log excerpt (structure only) attached to the verifier report |

## Non-functional

| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency: GET | p95 ≤ 300 ms per `GET /repos/:id/onboarding` on the dev stack. It reads the database only, with no clone read, GitHub call or model call. | integration test asserts no external call; request log `responseTime` over 20 calls |
| Latency: POST facts | Fact gathering ≤ 2 000 ms on a 5 000-file index (the index cap), excluding the model call | `onboarding.llm` `factsMs` on the demo repo and on a large fixture |
| Latency: POST model | One structured request, 90 s timeout per attempt, ≤ 2 attempts (the request plus at most one re-ask). The page shows the generating state throughout. | `onboarding.llm` `durationMs`; OG-AC18 |
| Model input | ≤ 6 000 estimated tokens (⌈chars ÷ 4⌉) on the first attempt; facts only, no whole file | OG-AC13 |
| Model output | Max output tokens 8 000 per attempt. Reasoning "flash" models spend tokens on reasoning before the JSON (`server/INSIGHTS.md`, 2026-11-30). | unit test of the request options |
| Call count | 1 structured request per POST on the model path, ≤ 1 schema re-ask, 0 on skeleton paths that skip the model, 0 on GET | OG-AC4, OG-AC5, OG-AC15 |
| LLM cost | At the default `deepseek/deepseek-v4-flash` price ($0.14 in, $0.28 out per 1M tokens): typical ≈ 5 000 in + 3 000 out ≈ $0.002 per generation; worst case (6 000 in + 8 000 out, then a re-ask of ≈ 14 100 in + 8 000 out) ≤ $0.01 | `onboarding.llm` `costUsd` |
| Clone reads | Targeted reads only (fixed file names at the repo root and package directories); ≤ 256 KB per file; lockfiles and env files are checked for presence and never read; ≤ 10 package directories | unit test with a fake clone reader counting reads; sentinel content in a lockfile and `.env` never appears in facts |
| Payload | Stored tour and GET body ≤ 64 KB per repo. Architecture body ≤ 3 000 chars, diagram ≤ 4 000 chars, why line ≤ 160, step note ≤ 120, task title ≤ 120, task detail ≤ 400 chars. Reading path ≤ 15 rows, critical paths ≤ 9 rows, run steps ≤ 10, first tasks ≤ 5 with ≤ 5 files each. Longer texts are cut; extra items are dropped in model order. | unit test on a maximal answer |
| Rate | `POST /repos/:id/onboarding` ≤ 10 requests per minute per client; excess gets 429 with no model request (same as PR Brief). The global 120 per minute still applies. | integration test |
| Security | Every untrusted fact stays data in delimited blocks (OG-AC14). Model markdown goes only through the hardened renderer: raw HTML as text, links limited to http(s), mailto and relative, no `//host`, no image fetch (OG-AC16). Mermaid runs with `securityLevel: "strict"`. Only validated paths become links (OG-AC8); only allowed command forms are offered for copying (OG-AC9). Clone reads are containment-checked, so a committed symlink cannot read outside the clone. Lockfiles and env files are never read. Logs carry structure only, with no secrets. Tenancy is checked on both endpoints (OG-AC20). Facts come from the default-branch clone and its index, never from PR branches. Residual risk accepted: model-written http(s) links inside the architecture body stay clickable (new tab, `noopener noreferrer nofollow`), as in the Project Context preview. | unit tests with a capturing logger; integration tests; `security-reviewer` pass on the diff |
| Accessibility | Regenerate, Generate, collapse toggles, "On this page" links, Open links and copy buttons are keyboard-reachable buttons or links. Each has an accessible name ("Copy command: pnpm install", "Open src/server.ts on GitHub"). Collapse toggles expose `aria-expanded`. The tour area sets `aria-busy` while generating. Errors and notices use `role="alert"`, not a second `role="status"` (`client/INSIGHTS.md`, 2026-11-29). | client component tests (role queries) + keyboard-only UI check |
| i18n | Every user-visible string of the page comes from the `onboarding` message namespace (`client/messages/en/onboarding.json`). Section titles match the design. The outdated `generate.body` copy is replaced (G14). Model text is not translated. | grep the tour UI for hard-coded strings; UI check |

## Edge cases & failure modes

| Case | Expected behaviour | Covered by |
|---|---|---|
| Repo never generated | Empty state with Generate; no model call on open | OG-AC2, OG-AC4 |
| Add repository screen at `/onboarding` | Unchanged; the Onboarding Tour nav item is not highlighted there | OG-AC1 |
| Seed repo without clone and without index (`acme/payments-api`) | Skeleton `clone_missing`; each section shows its empty note; never an empty page | OG-AC10 |
| Index `partial` because of one parse error | Skeleton with "Index incomplete — Resync" and the partial index facts (owner decision) | OG-AC10 |
| Repo-intel flag off | Skeleton `index_missing`; Resync is offered but cannot help. Accepted: the flag is a dev-only setting. | OG-AC10 |
| Python or Go repo (no JS/TS files indexed) | Skeleton `index_missing` with stack, structure and run facts | OG-AC10 |
| Model not configured (no key for the provider) | Skeleton `model_not_configured` with a Settings link; no request | OG-AC10 |
| Provider error, timeout or provider 429 | Skeleton `model_failed` after the client's transport retries; a stored model tour is kept | OG-AC10, OG-AC11 |
| Answer invalid twice | Skeleton `model_invalid_output`; `reasks: 1` in the log | OG-AC10, OG-AC15 |
| Regenerate fails while a good model tour is stored | Stored tour kept, notice with Retry | OG-AC11 |
| Index resynced to a newer SHA after generation | Stale marker with both short SHAs; Regenerate replaces | OG-AC12, OG-AC5 |
| Skeleton built with no index, index built later | Marked stale (tour SHA null, current SHA set) | OG-AC12 |
| Model invents a path, uses `./`, `\`, `:line`, wrong case, or cites a trimmed-away file | Normalised; anything that does not match is dropped | OG-AC8 |
| Model adds, reorders or omits reading-path or critical-path rows | Rows stay deterministic; only matching why lines attach | OG-AC6, OG-AC7, OG-AC8 |
| Fewer than 3 first tasks survive validation | Survivors shown; 0 → an empty note; nothing made up | OG-AC8 |
| Model proposes `./scripts/dev.sh`, `pnpm install` at a root without a lockfile, `curl … \| sh`, or chained commands | Dropped | OG-AC9 |
| All run steps dropped | Section shows "No run commands could be confirmed from the repo's scripts"; the count is in the log | OG-AC9, OG-AC15 |
| Multi-package repo without a root manifest (the demo repo) | Each step carries its package directory; copy runs it there | OG-AC9, OG-AC17 |
| No edges in the index (graph build failed or tiny repo) | Critical paths section shows an empty note | OG-AC7 |
| Many routes, scripts, dependencies or a long README | Always-on caps, then T1 → T4; the guard is unreachable in practice | OG-AC13 |
| Huge repo (> 5 000 files) | Index holds the first 5 000; the header says "index of 5,000 files". Accepted: the count is accurate for the index | OG-AC3 |
| Prompt injection in README, script, path, endpoint string or manifest | Stays inside its untrusted block; only validated paths and commands survive; markdown rendered safely | OG-AC14, OG-AC8, OG-AC9, OG-AC16 |
| Invalid Mermaid diagram | Shown as a plain code block | OG-AC16 |
| Clone file is a symlink pointing outside the clone | Read refused; that fact omitted | Non-functional · Security |
| Double click on Regenerate | Controls disabled while pending | OG-AC18 |
| Two tabs regenerate at once | Both run, and the last write wins. Accepted for a single-user, local-first tool, bounded by the rate limit (same as PR Brief). | accepted (Non-functional · Rate) |
| Stored JSON in an older or unknown shape | Treated as no tour → empty state | OG-AC2 |
| Store write fails after a model request | 500, the previous tour stays, and the cost is still logged. Accepted: rare, and the user can retry. | OG-AC15 |
| Repo in another workspace | 404 on GET and POST | OG-AC20 |
| Repo removed | The cascade deletes the tour. Accepted: no handling needed (FK `ON DELETE CASCADE`, `server/src/db/schema/context.ts:121-123`). | accepted |
| `PUT /settings` with only the `onboarding` key would drop other feature-model overrides (`server/INSIGHTS.md`, 2026-12-06) | Not changed by this feature; the default is already OpenRouter. When overriding for the demo, send the full `feature_models` map. | accepted (existing Settings behaviour) |

## Open questions

None. Every remaining question was closed on 2026-12-06 by the main session on the owner's
delegation, taking the lightest default consistent with the requirements:

- **Q1, header values.** N = files indexed at generation; "last refreshed" = the tour's `generated_at`.
  → OG-AC3.
- **Q2, reading path length.** The reading path is the ranked fact list itself (≤ 15), one list and one
  cap. → OG-AC6.
- **Q3, critical-path rows.** Distinct files of ≤ 3 chains in chain order. → OG-AC7.
- **Q4, Open target.** GitHub at the tour's indexed SHA, new tab, existing link builder. → OG-AC7.
- **Q5, first visit.** Empty state with an explicit Generate (PR Brief precedent, no unasked cost). →
  OG-AC2.
- **Q6, failed regeneration.** A skeleton never replaces a stored model tour (PR Brief precedent). →
  OG-AC11.
- **Q7, invalid diagram.** Shown as a code block (the owner's "else as a code block"). → OG-AC16.
- **Q8, command sources.** npm/pnpm/yarn/bun, Compose, Make and env-example copy only; shell scripts
  such as `./scripts/dev.sh` are not allowed. → OG-AC9, Non-goals.
- **Q9, env step and comments.** Env example presence only; notes shown, never copied; `cd <dir> && `
  prefix outside the root. → OG-AC9, OG-AC17.
- **Q10, log line on skeleton paths.** One line on every POST that reaches generation, `calls` 0 or 1.
  → OG-AC15.
- **Q11, extra caps and timings.** README ≤ 2 000 chars, ≤ 5 signatures per file, ≤ 25 dependency
  names per manifest, ≤ 10 crons, ≤ 10 run steps, 8 000 max output tokens, 90 s per attempt. →
  Contracts, Non-functional.

## Traceability

Filled after implementation from the plan-verifier's final matrix. Until then, the live copy is the AC
coverage table in `docs/plans/onboarding-tour.md`.

| AC-ID | Plan task | Test / check | Commit |
|---|---|---|---|
| OG-AC1 | | | |
| OG-AC2 | | | |
| OG-AC3 | | | |
| OG-AC4 | | | |
| OG-AC5 | | | |
| OG-AC6 | | | |
| OG-AC7 | | | |
| OG-AC8 | | | |
| OG-AC9 | | | |
| OG-AC10 | | | |
| OG-AC11 | | | |
| OG-AC12 | | | |
| OG-AC13 | | | |
| OG-AC14 | | | |
| OG-AC15 | | | |
| OG-AC16 | | | |
| OG-AC17 | | | |
| OG-AC18 | | | |
| OG-AC19 | | | |
| OG-AC20 | | | |

## Self-check

- [x] Every AC has an ID, a priority and a verification hint
- [x] Every AC is one EARS sentence with one trigger and one observable response
- [x] Every input in a criterion has a row in Inputs & provenance
- [x] Every budget has an explicit unit
- [x] Every edge case maps to an AC or is marked "accepted" with a reason
- [x] Every design gap is resolved, proposed, or a Non-goal
- [x] No implementation detail (no new paths, function names, layers, task steps). Existing code is cited only as evidence; endpoint paths are contracts; the plan path follows the `specs/README.md` convention.
- [x] Status is Approved only because no `[NEEDS CLARIFICATION` marker is left and approval was relayed (delegated approval, recorded as such)
- [x] Traceability table lists every AC-ID
