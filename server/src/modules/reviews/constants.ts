/**
 * Review module constants.
 */

/**
 * Studio review strategy. 'single-pass' = send the WHOLE diff in ONE LLM call.
 * We deliberately do NOT use 'auto'/map-reduce by default: map-reduce makes one
 * call PER FILE, which is slow and fragile (any single file's transient 5xx
 * fails the entire run) and unnecessary — the whole diff already fits the
 * model's context.
 */
export const REVIEW_STRATEGY = 'single-pass' as const;

/** How many multi-agent runs `GET /multi-agent-runs` returns (newest first). */
export const RECENT_MULTI_RUNS_LIMIT = 10;

/** Failure text of every agent run of a multi-run whose PR has no changed files (nothing to review). */
export const EMPTY_DIFF_ERROR = 'Empty diff: the PR has no changed files';
