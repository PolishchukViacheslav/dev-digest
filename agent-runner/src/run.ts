import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { LLMProvider, GitHubReviewPayload, CiResultArtifact, CiArtifactFinding, CiErrorKind, CiVerdict } from '@devdigest/shared';
import { reviewPullRequest, toReviewPayload, gateTriggered, countBlockers, wrapUntrusted } from '@devdigest/reviewer-core';
import { loadManifest } from './manifest.js';
import { loadSkillBodies } from './skills.js';
import { resolvePrContext, type CiEnv } from './context.js';
import { parseUnifiedDiff, stripIgnoredFiles } from './diff.js';
import { fetchPrDiff, postGithubReview, postPrComment, type FetchLike } from './github.js';
import { buildResultArtifact } from './artifact.js';
import { LogCollector } from './log.js';
import { selectMemory } from './memory.js';
import { getVersionInfo } from './version.js';
import {
  DiffUnavailableError,
  GithubApiError,
  LlmCallError,
  MissingSecretError,
  asRunnerError,
  errorKindOf,
} from './errors.js';
import { redactText } from './redact.js';

/**
 * `runCi` — the runner's single orchestration entry point (T8). Mirrors the
 * pipeline a local studio review runs (assemblePrompt/wrapUntrusted →
 * completeStructured → groundFindings, all INSIDE `reviewPullRequest`) so CI
 * and local stay in parity (AC-36): this file never re-implements or
 * hand-rolls any of that — it only resolves CI-specific inputs (manifest,
 * skills, diff, PR context) and hands them to the SAME reviewer-core engine
 * the studio calls, then turns the grounded result into GitHub side effects.
 *
 * Deterministic gate (AC-23): the GitHub review event + blocker count are
 * computed from `countBlockers`/`gateTriggered` + the manifest's `ci_fail_on`
 * against the GROUNDED findings — never from `review.verdict` (the model's
 * self-report), which is discarded here on purpose.
 *
 * Hard-fail (Q5): a single try/catch wraps the ENTIRE pipeline. Any failure —
 * invalid manifest (AC-20), missing skill file, unresolvable CI context,
 * diff-fetch failure, or an LLM/model-call error inside `reviewPullRequest` —
 * short-circuits to `{ exitCode: 1, artifact: null, posted: null }`: nothing is
 * posted, and a best-effort `failed` artifact is written whose `error_kind`
 * comes from the typed error class (errors.ts). Stage wrappers only translate
 * an untyped throw into its typed `RunnerError`; never add per-stage catches
 * that post partial state (no synthetic review skeleton). Secret values are
 * redacted from the artifact, the log and the returned error (CI-AC16).
 */

export type PostAs = 'github_review' | 'pr_comment' | 'none';

export interface RunCiDeps {
  /** Directory containing `agents/` and `skills/` (checked-in `.devdigest/`). */
  devdigestDir: string;
  env: CiEnv;
  /** Injected LLM provider — `OpenRouterProvider` in production, a stub in tests. */
  llm: LLMProvider;
  /** How to post the result — `'github_review' | 'pr_comment' | 'none'` (AC-24). */
  postAs: PostAs;
  /** Absolute path to write the `CiResultArtifact` JSON to. */
  resultPath: string;
  fetchImpl?: FetchLike;
  readFile?: typeof readFileSync;
  readDir?: typeof readdirSync;
  writeFile?: typeof writeFileSync;
  now?: () => number;
  /**
   * Override diff retrieval (tests supply a fixture diff directly instead of
   * hitting the GitHub API). Defaults to `fetchPrDiff` via the GitHub REST API.
   */
  fetchDiff?: (
    ctx: { owner: string; repo: string; prNumber: number },
    token: string,
    fetchImpl: FetchLike,
  ) => Promise<string>;
}

export interface RunCiSuccess {
  exitCode: number;
  artifact: CiResultArtifact;
  posted: { kind: PostAs; payload?: GitHubReviewPayload };
  blockers: number;
  gateTriggered: boolean;
  error?: undefined;
}

export interface RunCiFailure {
  exitCode: number;
  artifact: null;
  posted: null;
  blockers?: undefined;
  gateTriggered?: undefined;
  /** Failure message, with secret values redacted. */
  error: string;
  /** Typed failure kind, taken from the error class (also written as the artifact's `error_kind`). */
  errorKind: CiErrorKind;
}

export type RunCiResult = RunCiSuccess | RunCiFailure;

/** Extract file paths from a diff to help with memory ranking. */
function getChangedPaths(diff: ReturnType<typeof parseUnifiedDiff>): string[] {
  return Array.from(new Set(diff.files.map((f) => f.path)));
}

/** Extract added identifiers from diff to help with memory ranking. */
function getAddedIdentifiers(diff: ReturnType<typeof parseUnifiedDiff>): string[] {
  const identifiers = new Set<string>();
  // For each line in the raw diff that starts with '+' and is not '+++',
  // extract identifiers
  const lines = diff.raw.split('\n');
  for (const line of lines) {
    if (line.startsWith('+') && !line.startsWith('+++')) {
      // Simple extraction: split by non-alphanumeric and underscore
      const matches = line.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g);
      if (matches) {
        for (const match of matches) {
          if (match.length > 2) identifiers.add(match);
        }
      }
    }
  }
  return Array.from(identifiers);
}

/** Determine the verdict based on the gated outcome. */
function determineVerdict(gated: boolean, findings: CiArtifactFinding[]): CiVerdict | null {
  if (gated) return 'request_changes';
  if (findings.length > 0) return 'comment';
  return 'approve';
}

export async function runCi(deps: RunCiDeps): Promise<RunCiResult> {
  const readFile = deps.readFile ?? readFileSync;
  const readDir = deps.readDir ?? readdirSync;
  const writeFile = deps.writeFile ?? writeFileSync;
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const fetchDiffImpl = deps.fetchDiff ?? fetchPrDiff;
  const log = new LogCollector({ now });
  // Values that must never reach the artifact, the log or the returned error (CI-AC16).
  const secrets = [deps.env.OPENROUTER_API_KEY, deps.env.GITHUB_TOKEN];

  try {
    log.info('[agent-runner] Starting review');

    // 1. Validate CI context (PR number/title/body/repo) from env + event payload.
    const ctx = resolvePrContext(deps.env, readFile);
    log.info(`[agent-runner] context: ${ctx.owner}/${ctx.repo} PR #${ctx.prNumber}`);

    // 2. Load + validate the manifest BEFORE it is used for anything.
    const manifest = loadManifest(deps.devdigestDir, { readFile, readDir });
    log.info(`[agent-runner] manifest: agent=${manifest.name}, skills=${manifest.skills.length}`);

    // 3. Load skill bodies
    const skills = loadSkillBodies(deps.devdigestDir, manifest.skills, readFile);

    // 4. Check for OPENROUTER_API_KEY early
    if (!deps.env.OPENROUTER_API_KEY) {
      throw new MissingSecretError('OPENROUTER_API_KEY is not set');
    }

    // 5. Load memory and rank it
    let memoryJsonl = '';
    try {
      const memoryPath = path.join(deps.devdigestDir, 'memory.jsonl');
      memoryJsonl = readFile(memoryPath, 'utf8') as unknown as string;
    } catch {
      // Memory file is optional
    }

    // 6. Assemble the diff from the CI context. Strip DevDigest's own exported
    //    artifacts (`.devdigest/**`, the generated workflow) BEFORE parse.
    const githubToken = deps.env.GITHUB_TOKEN;
    if (deps.postAs !== 'none' && !githubToken) {
      throw new MissingSecretError(`GITHUB_TOKEN is required to post as '${deps.postAs}'`);
    }

    let rawDiff: string;
    try {
      rawDiff = await fetchDiffImpl(ctx, githubToken ?? '', fetchImpl);
    } catch (err) {
      throw asRunnerError(err, DiffUnavailableError, 'Could not fetch the PR diff');
    }
    const diff = parseUnifiedDiff(stripIgnoredFiles(rawDiff));
    log.info(`[agent-runner] diff: ${diff.files.length} files`);

    // 7. Select memory entries (CI-AC14): repo/global scope, ranked by overlap,
    //    confidence, recency; ≤ 10 entries and ≤ 2,000 tokens. reviewer-core
    //    fences the whole memory section as untrusted data.
    const changedPaths = getChangedPaths(diff);
    const addedIdentifiers = getAddedIdentifiers(diff);
    const memory = selectMemory({ changedPaths, addedIdentifiers, memoryJsonl });
    const memoryPulled = memory.pulled;
    log.info(`[agent-runner] memory: ${memoryPulled.length} of ${memory.available} entries`);
    if (memory.skipped > 0) log.info(`[agent-runner] memory: skipped ${memory.skipped} malformed line(s)`);

    // 8. Wrap the PR title with injection guard
    const wrappedTitle = wrapUntrusted('pr-title', ctx.title);
    const task = `Review PR #${ctx.prNumber}: ${wrappedTitle}`;

    // 9. Run the SAME engine the studio uses with memory entries
    const start = now();
    let outcome: Awaited<ReturnType<typeof reviewPullRequest>>;
    try {
      outcome = await reviewPullRequest({
        systemPrompt: manifest.system_prompt,
        model: manifest.model,
        diff,
        llm: deps.llm,
        strategy: manifest.strategy,
        skills,
        prDescription: ctx.body,
        task,
        // Plain entry lines: assemblePrompt wraps the memory section with wrapUntrusted (CI-AC14).
        memory: memory.promptEntries,
      });
    } catch (err) {
      throw asRunnerError(err, LlmCallError, 'LLM call failed');
    }
    const durationMs = now() - start;
    log.info(`[agent-runner] review completed in ${durationMs}ms`);

    // 10. Deterministic verdict/gate from GROUNDED findings + `ci_fail_on`
    const payload = toReviewPayload(outcome.review, {
      failOn: manifest.ci_fail_on,
      diff,
      title: manifest.name,
    });
    const blockers = countBlockers(outcome.review.findings, manifest.ci_fail_on);
    const triggered = gateTriggered(outcome.review.findings, manifest.ci_fail_on);

    log.result(`[agent-runner] findings=${outcome.review.findings.length} blockers=${blockers} gateTriggered=${triggered}`);

    // 11. Convert findings to artifact format
    const artifactFindings: CiArtifactFinding[] = outcome.review.findings
      .slice(0, 50)
      .map((f) => ({
        severity: f.severity,
        category: f.category,
        title: f.title.length > 200 ? f.title.slice(0, 200) : f.title,
        file: f.file,
        start_line: f.start_line,
        end_line: f.end_line,
      }));

    // 12. Get version info
    const versions = getVersionInfo(deps.devdigestDir, readFile);

    // 13. Calculate grounding counts
    const groundingKept = outcome.review.findings.length;
    const groundingDropped = outcome.dropped.length;

    // 14. Build + write the artifact before posting
    const verdict = determineVerdict(triggered, artifactFindings);
    const artifact = buildResultArtifact({
      ciSystem: ctx.ciSystem,
      repository: `${ctx.owner}/${ctx.repo}`,
      repositoryId: ctx.repositoryId,
      prNumber: ctx.prNumber,
      headSha: ctx.headSha,
      configSha: ctx.configSha,
      runId: ctx.runId,
      runAttempt: ctx.runAttempt,
      agent: manifest.name,
      manifestVersion: manifest.manifest_version ?? null,
      skills: manifest.skills,
      model: manifest.model,
      provider: manifest.provider,
      runnerVersion: versions.runner_version,
      dependencies: {
        reviewer_core: versions.reviewer_core_version,
        node: versions.node_version,
      },
      findings: artifactFindings,
      grounding: { kept: groundingKept, dropped: groundingDropped },
      verdict,
      failOn: manifest.ci_fail_on,
      gateTriggered: triggered,
      blockers,
      tokensIn: outcome.tokensIn ?? null,
      tokensOut: outcome.tokensOut ?? null,
      costUsd: outcome.costUsd,
      costSource: outcome.costSource,
      durationMs,
      memoryPulled,
      logLines: log.shrink(256 * 1024), // Shrink to fit in 256 KB total artifact
      errorKind: null,
      posted: deps.postAs,
      secrets,
    });

    writeFile(deps.resultPath, `${JSON.stringify(artifact, null, 2)}\n`);
    log.info(`[agent-runner] artifact written to ${deps.resultPath}`);

    // 15. Post per `post_as`
    try {
      if (deps.postAs === 'github_review') {
        await postGithubReview(ctx, githubToken as string, payload, fetchImpl);
        log.info('[agent-runner] posted as github_review');
      } else if (deps.postAs === 'pr_comment') {
        await postPrComment(ctx, githubToken as string, payload.body, fetchImpl);
        log.info('[agent-runner] posted as pr_comment');
      } else {
        log.info('[agent-runner] no post');
      }
    } catch (err) {
      throw asRunnerError(err, GithubApiError, 'Posting to GitHub failed');
    }

    // 16. Exit non-zero IFF the gate triggered
    return {
      exitCode: triggered ? 1 : 0,
      artifact,
      posted: { kind: deps.postAs, payload },
      blockers,
      gateTriggered: triggered,
    };
  } catch (err) {
    // Hard-fail: non-zero exit, nothing posted, a failed artifact (best effort).
    // The error kind comes from the error's class (errors.ts), never its text.
    const errorKind = errorKindOf(err);
    const message = redactText(err instanceof Error ? err.message : String(err), secrets);
    log.error(`[agent-runner] FAILED (${errorKind}): ${message}`);

    try {
      // Try to construct minimal context from env
      let ctx: ReturnType<typeof resolvePrContext> | null = null;
      try {
        ctx = resolvePrContext(deps.env, readFile);
      } catch {
        // If we can't resolve context, skip the artifact
        return { exitCode: 1, artifact: null, posted: null, error: message, errorKind };
      }

      let manifest = null;
      let versions = null;
      try {
        manifest = loadManifest(deps.devdigestDir, { readFile, readDir });
      } catch {
        // Continue without manifest data
      }

      try {
        versions = getVersionInfo(deps.devdigestDir, readFile);
      } catch {
        // Continue without version data
      }

      // Build a minimal failed artifact with what we have
      const failedArtifact = buildResultArtifact({
        ciSystem: ctx.ciSystem,
        repository: `${ctx.owner}/${ctx.repo}`,
        repositoryId: ctx.repositoryId,
        prNumber: ctx.prNumber,
        headSha: ctx.headSha,
        configSha: ctx.configSha,
        runId: ctx.runId,
        runAttempt: ctx.runAttempt,
        agent: manifest?.name ?? 'unknown',
        manifestVersion: manifest?.manifest_version ?? null,
        skills: manifest?.skills ?? [],
        model: manifest?.model ?? '',
        provider: manifest?.provider ?? '',
        runnerVersion: versions?.runner_version ?? '0.0.0',
        dependencies: {
          reviewer_core: versions?.reviewer_core_version ?? '0.0.0',
          node: versions?.node_version ?? process.version,
        },
        findings: [],
        grounding: null,
        verdict: null,
        failOn: null,
        gateTriggered: null,
        blockers: null,
        tokensIn: null,
        tokensOut: null,
        costUsd: null,
        costSource: null,
        durationMs: 0,
        memoryPulled: [],
        logLines: log.shrink(256 * 1024),
        errorKind,
        posted: deps.postAs,
        secrets,
      });

      writeFile(deps.resultPath, `${JSON.stringify(failedArtifact, null, 2)}\n`);
    } catch {
      // Best effort — if we can't write even a failed artifact, so be it
    }

    return { exitCode: 1, artifact: null, posted: null, error: message, errorKind };
  }
}
