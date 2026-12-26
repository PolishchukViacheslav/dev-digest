# CLAUDE.md — agent-runner

Bundled CI runner. A standalone package (`@devdigest/agent-runner`, not part of any workspace)
that is ncc-compiled into a single self-contained `dist/index.js`, embedded as
`.devdigest/runner/index.js` in the exported `devdigest/ci` PR, and executed by the **target
repo's own GitHub Actions** — entirely outside this repo's server, its DI graph, and its Postgres
instance.

## Module Layout

```
agent-runner/
├── src/
│   ├── index.ts              # CLI entry: wire deps and call runCi
│   ├── run.ts                # orchestration: context → manifest + skills + memory → review → post → artifact
│   ├── context.ts            # resolve PR context (owner/repo/number/title/body) from env + event payload
│   ├── manifest.ts           # load + validate AgentManifest from YAML
│   ├── skills.ts             # load skill bodies from .devdigest/skills/
│   ├── memory.ts             # rank memory entries by overlap + confidence + recency
│   ├── github.ts             # fetch diff + post review/comment via GitHub API
│   ├── artifact.ts           # build + validate v2 CiResultArtifact
│   ├── log.ts                # log collector (shrinkable to fit ≤256KB artifact)
│   ├── version.ts            # read runner + reviewer-core versions
│   ├── errors.ts             # RunnerError class
│   └── diff.ts               # minimal unified-diff parser
├── dist/index.js             # ncc-bundled output — the file actually shipped to target repos
├── package.json              # scripts: typecheck, build (ncc), test
├── tsconfig.json             # mirrors server/tsconfig.json's path aliases
├── README.md                 # user-facing setup guide
├── CLAUDE.md                 # this file
├── insights/INSIGHTS.md      # session learnings (auto-updated by /engineering-insights)
└── vitest.config.ts          # hermetic tests, LLM stubbed
```

## What This Package Does

1. **Resolves CI context**: reads `GITHUB_REPOSITORY`, `PR_NUMBER`, `ci_system`, and PR title/body from env + event payload.
2. **Loads configuration**: reads `.devdigest/agents/<slug>.yaml` manifest and `.devdigest/skills/*.md` bodies, validates both.
3. **Ranks memory**: reads `.devdigest/memory.jsonl` (optional), ranks ≤10 entries by overlap with diff + confidence + recency, ≤2000 tokens.
4. **Fetches the diff**: from GitHub API; drops only the exact files DevDigest generates (`GENERATED_FILES` in `src/diff.ts`: the CI file, manifest, memory, bundled runner), not all of `.devdigest/` or `.github/workflows/`, before parsing.
5. **Reviews via reviewer-core**: runs the same pipeline as local reviews (`assemblePrompt` / `wrapUntrusted` / `groundFindings` / deterministic gate).
6. **Builds v2 artifact**: `CiResultArtifact` with full provenance (ci_system, repository_id, run_id, head_sha, config_sha), outcome (status, error_kind, verdict, findings, grounding, stats), and memory_pulled, clamped to ≤50 findings and ≤256KB total.
7. **Posts per policy**: posts to PR as `github_review` (REQUEST_CHANGES or COMMENT), `pr_comment`, or nothing.
8. **Exits deterministically**: exit code 0 unless the gate triggered REQUEST_CHANGES or a hard failure occurred.

All logic is in `src/run.ts` (`runCi`), which takes every side effect as an injectable parameter so it can be unit-tested hermetically. `src/index.ts` only wires dependencies and maps the result to `process.exitCode`.

## Why This Package Intentionally Breaks the `SecretsProvider` Rule

Every other package in this repo funnels secrets through the injected `SecretsProvider`, and
`server/CLAUDE.md` states `LocalSecretsProvider` is the *only* place allowed to read
`process.env`. **That chokepoint is scoped to `server/` — it does not extend here.**

`agent-runner` runs as a CI step in a *different* repository's Actions runner. There is no
`Container`, no `SecretsProvider`, no DI graph to receive an injected secret from — the only
channel CI has for handing this process a credential is an environment variable set by the
workflow (`env:` / `secrets.*` in the generated GHA YAML). Reading `OPENROUTER_API_KEY` and
`GITHUB_TOKEN` directly from `process.env` in `src/index.ts` (or its helpers) is therefore the
**correct and only available mechanism**, not a violation of the server's secrets discipline.

Do not "fix" this by trying to inject a `SecretsProvider` here — there is nothing on the other end
of that abstraction once the bundle is running in someone else's CI. Do not log these values or
let them reach `devdigest-result.json` / any posted comment.

## Consuming `reviewer-core`

`reviewer-core` is consumed exactly like the server does: as **raw TypeScript source** via a
`tsconfig.json` path alias (`@devdigest/reviewer-core` → `../reviewer-core/src/index.ts`), never as
a built artifact — `reviewer-core` emits no JS (see `reviewer-core/CLAUDE.md`). `@devdigest/shared`
is resolved the same way, aliased to `../server/src/vendor/shared/index.ts`. `pnpm build` (`ncc`)
inlines both, plus their transitive deps, into `dist/index.js` so the shipped bundle has zero
runtime imports from `node_modules/@devdigest/*`.

Because this package embeds `reviewer-core`'s pipeline directly into a CI artifact that leaves this
repo, it **must preserve every reviewer-core invariant unchanged**:

- The `groundFindings()` gate is mandatory — never skip or make it conditional. A run where
  grounding drops every finding is a valid zero-finding APPROVE result, not an error.
- `wrapUntrusted()` + `INJECTION_GUARD` must wrap the diff and PR body before they reach the
  prompt — reuse `assemblePrompt`, which applies the guard internally; never hand-roll it.
- The posted verdict and exit code must come from the **deterministic** gate computation
  (`countBlockers`/gate against the manifest's `ci_fail_on`), never the model's self-reported
  verdict.

If a future change to `reviewer-core` would require bypassing any of the above just to make the
runner work, that is a signal the change belongs in a spec/plan discussion, not a quiet workaround
here.

## Do Not Touch Without Reading

- `src/index.ts` — CLI entry point; changes affect every future CI run across every target repo
  that has already installed this bundle.
- `tsconfig.json` — path aliases must keep resolving `reviewer-core` and `@devdigest/shared` to
  raw source, not a built artifact.

## Read When

- **Modifying the review pipeline this package calls into** → `reviewer-core/docs/pipeline.md`
- **Changing what gets embedded in the exported PR / workflow generation** →
  `server/src/modules/ci/` (owned by the server `ci` module, not this package)
- **Hit unexpected behavior (ncc bundling, path-alias resolution)** → `agent-runner/insights/gotchas.md`

## Session Context

Before starting any work in this module, read `insights/INSIGHTS.md` and treat it as high-confidence
guidance unless explicitly told otherwise. To confirm active loading: summarize the top 3 most
relevant points before beginning.

## End of Session

After completing work in this module, run `/engineering-insights` to update `insights/INSIGHTS.md`.
Do not skip — if capture requires a human trigger it will not happen consistently enough to
compound.
