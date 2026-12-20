import { readFileSync } from 'node:fs';
import { RunnerError } from './errors.js';

/**
 * Resolves the PR context (owner/repo/number/title/body/fork) from the
 * GitHub-Actions-injected env vars + the standard `pull_request` event
 * payload — "the CI context" the runner assembles the diff + PR body/title
 * from (T8 action). `GITHUB_REPOSITORY` and `PR_NUMBER` are explicit env vars
 * the generated workflow sets (`server/src/modules/ci/workflow.ts`);
 * `GITHUB_EVENT_PATH` is a default GitHub Actions runtime var (always present)
 * pointing at the JSON payload for the triggering event, which carries the
 * (untrusted, author-controlled) PR title/body and the fork flag.
 */

export type CiSystem = 'gha' | 'circle' | 'jenkins' | 'cli';

export interface CiEnv {
  GITHUB_REPOSITORY?: string;
  PR_NUMBER?: string;
  GITHUB_EVENT_PATH?: string;
  DEVDIGEST_CI_SYSTEM?: string;
  GITHUB_ACTIONS?: string;
  GITHUB_REPOSITORY_ID?: string;
  GITHUB_RUN_ID?: string;
  GITHUB_RUN_ATTEMPT?: string;
  PR_HEAD_SHA?: string;
  [key: string]: string | undefined;
}

export interface PrContext {
  owner: string;
  repo: string;
  prNumber: number;
  /** PR title (untrusted, author-controlled). */
  title: string;
  /** PR body/description (untrusted, author-controlled). */
  body: string;
  /** True when the PR head is a fork — informational only; the workflow
   *  itself is responsible for never scheduling this job for fork PRs. */
  isFork: boolean;
  /** CI system where the runner is executing. */
  ciSystem: CiSystem;
  /** GitHub Actions run ID (gha only). */
  runId: number | null;
  /** GitHub Actions run attempt (gha only). */
  runAttempt: number | null;
  /** GitHub repository ID (gha only). */
  repositoryId: number | null;
  /** PR head SHA (40-hex). */
  headSha: string;
  /** Base SHA (40-hex, gha only; null for other CI systems). */
  configSha: string | null;
}

interface PullRequestEventPayload {
  pull_request?: {
    number?: number;
    title?: string;
    body?: string | null;
    head?: { repo?: { fork?: boolean } | null; sha?: string };
    base?: { sha?: string };
  };
}

function readEventPayload(
  eventPath: string | undefined,
  readFile: typeof readFileSync,
): PullRequestEventPayload | null {
  if (!eventPath) return null;
  let raw: string;
  try {
    raw = readFile(eventPath, 'utf8') as unknown as string;
  } catch {
    return null;
  }
  try {
    return JSON.parse(raw) as PullRequestEventPayload;
  } catch {
    return null;
  }
}

function resolveCiSystem(env: CiEnv): CiSystem {
  const explicit = env.DEVDIGEST_CI_SYSTEM;
  if (explicit === 'gha' || explicit === 'circle' || explicit === 'jenkins' || explicit === 'cli') {
    return explicit;
  }

  // Auto-detect gha when GITHUB_ACTIONS is true
  if (env.GITHUB_ACTIONS === 'true') {
    return 'gha';
  }

  // Default to cli
  return 'cli';
}

/** Validate SHA format (40 hex characters). */
function validateSha(sha: string | undefined, name: string): string {
  if (!sha || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new RunnerError(
      `${name} must be a 40-character hex string (got: ${JSON.stringify(sha)})`,
    );
  }
  return sha;
}

/** Resolve the PR context from env + (best-effort) event payload. */
export function resolvePrContext(
  env: CiEnv,
  readFile: typeof readFileSync = readFileSync,
): PrContext {
  // 1. Validate GITHUB_REPOSITORY
  const repository = env.GITHUB_REPOSITORY;
  if (!repository || !repository.includes('/')) {
    throw new RunnerError(
      `GITHUB_REPOSITORY must be set to "owner/name" (got: ${JSON.stringify(repository)})`,
    );
  }
  const [owner, repo] = repository.split('/', 2) as [string, string];

  // 2. Validate PR_NUMBER
  const event = readEventPayload(env.GITHUB_EVENT_PATH, readFile);
  const pr = event?.pull_request;

  const prNumberRaw = env.PR_NUMBER ?? (pr?.number != null ? String(pr.number) : undefined);
  const prNumber = prNumberRaw ? Number(prNumberRaw) : NaN;
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new RunnerError(
      `PR_NUMBER must resolve to a positive integer (env PR_NUMBER=${JSON.stringify(env.PR_NUMBER)}, event pull_request.number=${JSON.stringify(pr?.number)})`,
    );
  }

  // 3. Resolve CI system
  const ciSystem = resolveCiSystem(env);

  // 4. Resolve head SHA
  let headSha: string;
  if (ciSystem === 'gha') {
    // On gha, prefer the event payload's head.sha
    headSha = validateSha(pr?.head?.sha ?? env.PR_HEAD_SHA, 'head_sha');
  } else {
    // On other CI systems, use PR_HEAD_SHA from env
    headSha = validateSha(env.PR_HEAD_SHA, 'PR_HEAD_SHA');
  }

  // 5. Resolve config SHA (base SHA on gha, null elsewhere)
  let configSha: string | null = null;
  if (ciSystem === 'gha') {
    configSha = pr?.base?.sha ?? null;
  }

  // 6. Parse gha-specific fields (runId, runAttempt, repositoryId)
  let runId: number | null = null;
  let runAttempt: number | null = null;
  let repositoryId: number | null = null;

  if (ciSystem === 'gha') {
    if (env.GITHUB_RUN_ID) {
      runId = Number(env.GITHUB_RUN_ID);
      if (!Number.isInteger(runId) || runId <= 0) {
        throw new RunnerError(
          `GITHUB_RUN_ID must be a positive integer (got: ${JSON.stringify(env.GITHUB_RUN_ID)})`,
        );
      }
    }

    if (env.GITHUB_RUN_ATTEMPT) {
      runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
      if (!Number.isInteger(runAttempt) || runAttempt <= 0) {
        throw new RunnerError(
          `GITHUB_RUN_ATTEMPT must be a positive integer (got: ${JSON.stringify(env.GITHUB_RUN_ATTEMPT)})`,
        );
      }
    }

    if (env.GITHUB_REPOSITORY_ID) {
      repositoryId = Number(env.GITHUB_REPOSITORY_ID);
      if (!Number.isInteger(repositoryId) || repositoryId <= 0) {
        throw new RunnerError(
          `GITHUB_REPOSITORY_ID must be a positive integer (got: ${JSON.stringify(env.GITHUB_REPOSITORY_ID)})`,
        );
      }
    }
  }

  return {
    owner,
    repo,
    prNumber,
    title: pr?.title ?? '',
    body: pr?.body ?? '',
    isFork: pr?.head?.repo?.fork ?? false,
    ciSystem,
    runId,
    runAttempt,
    repositoryId,
    headSha,
    configSha,
  };
}
