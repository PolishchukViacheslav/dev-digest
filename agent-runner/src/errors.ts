import type { CiErrorKind } from '@devdigest/shared';

/**
 * RunnerError — base class for every failure the runner knows how to name.
 * Each subclass carries the `CiErrorKind` the failed `devdigest-result.json`
 * reports (CI-AC16), so `runCi`'s single top-level catch picks the kind from
 * the error's TYPE, never from its message text. Any error that is not a
 * `RunnerError` (a bug, an unexpected throw) is reported as `internal`.
 *
 * All of them are handled identically by `runCi`: hard-fail, no PR post,
 * a failed artifact, non-zero exit (decision Q7).
 */
export class RunnerError extends Error {
  readonly kind: CiErrorKind;

  constructor(message: string, kind: CiErrorKind = 'internal', options?: ErrorOptions) {
    super(message, options);
    this.name = 'RunnerError';
    this.kind = kind;
  }
}

/** The manifest or a skill it references is missing, unreadable or invalid. */
export class ManifestInvalidError extends RunnerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'manifest_invalid', options);
    this.name = 'ManifestInvalidError';
  }
}

/** A required secret (`OPENROUTER_API_KEY`, or the GitHub token needed to post) is not set. */
export class MissingSecretError extends RunnerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'missing_api_key', options);
    this.name = 'MissingSecretError';
  }
}

/** The PR diff could not be fetched (GitHub error, network error, diff too large). */
export class DiffUnavailableError extends RunnerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'diff_unavailable', options);
    this.name = 'DiffUnavailableError';
  }
}

/** Posting the review or comment to GitHub failed. */
export class GithubApiError extends RunnerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'github_error', options);
    this.name = 'GithubApiError';
  }
}

/** The model call inside reviewer-core failed (provider error, timeout, invalid output). */
export class LlmCallError extends RunnerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'llm_error', options);
    this.name = 'LlmCallError';
  }
}

/** The artifact error kind for any thrown value: the class decides, never the message. */
export function errorKindOf(err: unknown): CiErrorKind {
  return err instanceof RunnerError ? err.kind : 'internal';
}

/** Wrap a non-runner error in `Wrap`, keeping runner errors (already typed) as they are. */
export function asRunnerError(
  err: unknown,
  Wrap: new (message: string, options?: ErrorOptions) => RunnerError,
  prefix: string,
): RunnerError {
  if (err instanceof RunnerError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return new Wrap(`${prefix}: ${message}`, { cause: err });
}
