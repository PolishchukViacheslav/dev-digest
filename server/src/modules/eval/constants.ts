/** Eval pipeline limits (specs/eval-pipeline.md). Pure constants: no imports. */

export const FRAGMENT_MAX_CHARS = 65_536;
export const PR_TITLE_MAX = 300;
export const PR_DESCRIPTION_MAX = 4_000;
export const CASE_NAME_MAX = 80;
export const EXPECTATION_TITLE_MAX = 200;
export const MAX_CASES_PER_AGENT = 50;
export const MAX_STORED_FINDINGS = 50;
export const MAX_STORED_DROPPED = 50;
export const RUN_HISTORY_LIMIT = 50;
export const DASHBOARD_RECENT_RUNS = 20;
export const DASHBOARD_TREND_POINTS = 10;
export const RUN_CONCURRENCY = 3;
export const CASE_TIMEOUT_MS = 150_000;

/** Phase 2 (cost cap, run timeout). */
export const RUN_COST_CAP_USD = 1;
export const RUN_TIMEOUT_MS = 900_000;

/** Trusted, fixed task line. PR title and description are untrusted and go in the pr-description block, never here. */
export const EVAL_TASK_LINE =
  'Review this change. Report only distinct, defensible findings, each citing an exact file and line range in the diff; zero findings is valid.';
