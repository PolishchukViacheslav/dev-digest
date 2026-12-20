/**
 * Agent stats constants (domain ring). Limits come from specs/export-to-ci.md.
 */

/** Selectable periods in days (decision Q14): Agent Performance 7 / 30 / 90, Stats tab fixed at 30. */
export const STATS_PERIODS = [7, 30, 90] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export const DEFAULT_STATS_PERIOD: StatsPeriod = 30;

/** Run history and CI-tab history show the newest 20 runs, no pagination (decision Q24, CI-AC29). */
export const RUN_HISTORY_LIMIT = 20;

/** "Findings by severity" shows six UTC Monday-start weeks w1 (oldest) … w6 (current) (CI-AC28). */
export const WEEKLY_BARS = 6;

/** "Most-used skills" / "Most-pulled memory" list the top 5 (CI-AC28). */
export const TOP_USAGE_LIMIT = 5;
/** `top_memory[].text` limit in the AgentStats contract. */
export const TOP_MEMORY_TEXT_MAX = 120;

/** Agent Performance row expansion: "last 5 runs" (CI-AC31). */
export const RECENT_RUNS_LIMIT = 5;

/** Known-cost runs in the small per-agent cost trend. */
export const TREND_RUNS_LIMIT = 10;

/** Cost slice for runs whose agent no longer exists (CI-AC32). */
export const DELETED_AGENT_LABEL = 'Deleted agent';
/** Cost slice for runs without a recorded model. */
export const UNKNOWN_MODEL_LABEL = 'Unknown model';

export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;
