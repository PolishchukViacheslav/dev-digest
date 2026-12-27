# @devdigest/agent-runner

The **DevDigest CI runner** — a standalone CLI that runs a DevDigest review agent
inside a *target repository's own CI* (GitHub Actions), entirely outside this
repo's server, its DI graph, and its Postgres instance.

`src/index.ts` is `ncc`-bundled into a single self-contained `dist/index.js`,
embedded as `.devdigest/runner/index.js` in the exported `devdigest/ci` PR, and
executed by the target repo's workflow as `node .devdigest/runner/index.js`.

## What it does

1. **Loads + validates** the checked-in manifest `.devdigest/agents/<slug>.yaml`
   and skill bodies `.devdigest/skills/*.md` from the target repo's working tree
   (validated against `AgentManifest` before use).
2. **Resolves the PR context** (owner / repo / number / title / body / fork flag)
   from CI env vars + the `pull_request` event payload.
3. **Fetches the PR diff** via the GitHub REST API (native `fetch`, no octokit)
   and strips DevDigest's own exported files (`.devdigest/**`, the generated
   workflow) before parsing.
4. **Runs the exact same `reviewer-core` pipeline** a local studio review uses —
   `assemblePrompt` / `wrapUntrusted` / `completeStructured` / mandatory
   `groundFindings` gate — via `reviewPullRequest`, with an injected
   `OpenRouterProvider`.
5. **Computes a deterministic verdict** from the *grounded* findings + the
   manifest's `ci_fail_on` (`countBlockers` / `gateTriggered`), never from the
   model's self-reported verdict.
6. **Writes `devdigest-result.json`** (`CiResultArtifact`) — the artifact the
   studio ingests — then **posts** to the PR (`github_review` | `pr_comment` |
   `none`) and **exits non-zero iff** the gate triggered `REQUEST_CHANGES`.

All orchestration lives in `src/run.ts` (`runCi`), which takes every side effect
(fs, `fetch`, LLM provider, clock, diff retrieval) as an injectable dependency so
it can be unit-tested hermetically. `src/index.ts` only wires those to the real
world and maps the result onto `process.exitCode`.

## Requirements — sibling source packages

This package is **not fully self-contained on its own**. It consumes
`reviewer-core` and the shared Zod contracts **as raw TypeScript source** via
`tsconfig.json` path aliases (exactly like the server does — this is intended,
not a workaround; `reviewer-core` emits no JS). To typecheck, test, or build the
runner, these folders **must exist as siblings** in the expected layout:

```
<repo-root>/
├── agent-runner/                      # this package
│   └── tsconfig.json                  # declares the aliases below
├── reviewer-core/
│   └── src/index.ts                   # → @devdigest/reviewer-core
└── server/
    └── src/vendor/shared/
        └── index.ts                   # → @devdigest/shared
```

Path aliases declared in `agent-runner/tsconfig.json`:

| Alias | Resolves to |
|-------|-------------|
| `@devdigest/reviewer-core` | `../reviewer-core/src/index.ts` |
| `@devdigest/reviewer-core/*` | `../reviewer-core/src/*` |
| `@devdigest/shared` | `../server/src/vendor/shared/index.ts` |
| `@devdigest/shared/*` | `../server/src/vendor/shared/*` |

If you lift this module onto a fresh branch or repo, bring `reviewer-core/` and
`server/src/vendor/shared/` along (or re-point the aliases). `pnpm build` (`ncc`)
inlines both packages plus their transitive deps into `dist/index.js`, so the
**shipped bundle** has zero runtime imports from `node_modules/@devdigest/*` — the
sibling requirement is a **build/dev-time** requirement only.

## Commands

```bash
pnpm install        # install deps (yaml, zod + dev tooling)
pnpm typecheck      # tsc --noEmit -p tsconfig.json
pnpm test           # vitest run (hermetic; LLM stubbed, no network)
pnpm build          # ncc build src/index.ts -o dist  →  dist/index.js
```

`dist/` and `node_modules/` are git-ignored — `dist/index.js` is a generated
artifact, regenerate it with `pnpm build`.

## Runtime environment (set by the target repo's workflow)

The runner reads these directly from `process.env`. This is the **correct and
only** channel for secrets here: the bundle runs in someone else's CI, where
there is no `SecretsProvider` / DI graph to inject from (see `CLAUDE.md`).

| Variable | Required | Purpose |
|----------|----------|---------|
| `OPENROUTER_API_KEY` | yes | LLM credential → `OpenRouterProvider` |
| `GITHUB_TOKEN` | when `post_as` ≠ `none` | fetch the diff + post the review/comment |
| `GITHUB_REPOSITORY` | yes | `owner/name` of the target repo |
| `PR_NUMBER` | yes¹ | PR to review |
| `GITHUB_EVENT_PATH` | auto (GHA) | `pull_request` event payload (title/body/fork) |
| `DEVDIGEST_DIR` | no | override the `.devdigest` dir (default: `cwd/.devdigest`) |
| `DEVDIGEST_RESULT_PATH` | no | override artifact path (default: `cwd/devdigest-result.json`) |
| `DEVDIGEST_POST_AS` | no | `github_review` (default) \| `pr_comment` \| `none` |

¹ Falls back to `pull_request.number` from the event payload if `PR_NUMBER` is unset.

Secrets are never logged and never written to `devdigest-result.json` or any
posted comment.

## Cost source in the artifact

`devdigest-result.json` carries the optional `outcome.cost_source` next to `outcome.cost_usd`:

- `provider` — OpenRouter reported the amount charged (`usage.cost`) for every model call of the review, retries
  included; the studio shows the cost as **billed**.
- `null` — the cost is unknown (an attempt reported no charge). This runner has no price book, so it never writes
  `estimate`.

The field is optional and `schema_version` stays 2, so artifacts from older runners still validate. Repositories
exported before the field existed keep reporting their CI costs as "estimated · source not recorded" in the studio
until **Update CI config** ships the new runner bundle (rebuild `dist/` with `pnpm build` before exporting).

## Exit codes

- `0` — review completed; the deterministic gate did **not** request changes.
- `1` — gate triggered `REQUEST_CHANGES`, **or** a hard failure anywhere in the
  pipeline (invalid manifest, missing skill file, unresolvable CI context,
  diff-fetch error, or an LLM/model-call error). On hard failure the runner posts
  nothing and writes no artifact — a failure upstream of "we have a grounded
  review" produces **nothing**, never a synthetic review.

## Invariants (do not break)

Because this package embeds `reviewer-core`'s pipeline into an artifact that
leaves this repo, it must preserve every reviewer-core invariant:

- The `groundFindings()` gate is mandatory — never skip or make it conditional.
  An all-dropped result is a valid zero-finding APPROVE, not an error.
- `wrapUntrusted()` + `INJECTION_GUARD` must wrap the diff and PR body before they
  reach the prompt — reuse `assemblePrompt`; never hand-roll it.
- The posted verdict and exit code come from the **deterministic** gate against
  the manifest's `ci_fail_on`, never the model's self-reported verdict.

See `CLAUDE.md` for the full rationale and `insights/INSIGHTS.md` for gotchas.

## Setup

### Secrets

The generated workflow needs two secrets configured in the target repository:

1. **`OPENROUTER_API_KEY`** (required) — Your OpenRouter API key. The runner uses this to call the LLM.
   Set it in the target repo's GitHub Settings → Secrets and variables → Actions.

2. **`GITHUB_TOKEN`** (required for GitHub Actions; optional for CircleCI/Jenkins/CLI) — A GitHub personal access token or repository token with these permissions:
   - **Contents** — read (fetch the diff from the GitHub API)
   - **Pull requests** — write (post the review or comment)
   - **Workflows** — write (if the generated workflow needs to push commits)
   - **Actions** — read (optional; only if you want to list or download artifacts from other Actions)

   For GitHub Actions, you can use the automatically-provided `${{ secrets.GITHUB_TOKEN }}` (the job token) instead of a personal token. It has the necessary permissions by default.

   For CircleCI and Jenkins, provide your own GitHub token via their secret management UI.

### Required check (GitHub Actions only)

After the first run succeeds, add "DevDigest Review" as a required check in the target repo's branch protection rules:

1. Go to **Settings** → **Branches** → **Branch protection rules** (usually on `main`)
2. Click **Edit** (or create a new rule if none exists)
3. Under **Require status checks to pass before merging**, search for and add `DevDigest Review`
4. Save

This ensures that PRs must pass the DevDigest review (or return exit code 0 if `ci_fail_on` is `never`) before they can merge.

### Base-commit isolation

**GitHub Actions** (`target: gha` in the export) automatically isolates the review to the base commit of the PR. The workflow checks out only the base branch (`github.event.pull_request.base.sha`) without credentials, so the PR head's code is never on disk alongside the secret. This protects against secrets being leaked via the PR code or a malicious workflow step.

**CircleCI, Jenkins, and the generic CLI script** do not isolate the base commit — they check out the working tree (including PR changes) before the runner starts. Only use these targets when you trust the PR author's code. For untrusted PRs, use GitHub Actions (the generated `.github/workflows/devdigest-review.yml`) and configure the fork policy below.

### Fork policy (CircleCI and Jenkins)

CircleCI and Jenkins will run workflows on PRs from forks by default, **even if the fork author is untrusted**. The runner will execute with the target repo's secrets, so a malicious PR can steal them.

**Recommended:** Disable forked PR builds in your CI system:
- **CircleCI**: Settings → Advanced → "Build forked pull requests" → **Off**
- **Jenkins**: Job configuration → **Scan repository and report (without build)** for forks, or disable fork PRs entirely

**GitHub Actions** does not have this problem because:
1. The workflow runs on the base commit (untrusted PR code is not checked out)
2. GitHub automatically disables secret access for fork PRs (the `GITHUB_TOKEN` is read-only)
3. The DevDigest export workflow includes an explicit fork check: `if: github.event.pull_request.head.repo.full_name == github.repository`

This means GitHub Actions is the only target where you can safely review PRs from untrusted forks without leaking your secrets.
