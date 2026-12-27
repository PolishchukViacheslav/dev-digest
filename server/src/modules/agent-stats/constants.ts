/**
 * Agent stats constants (domain ring). Limits come from specs/export-to-ci.md.
 */

/** Window limits come from the shared contract so the client and the server cannot drift. */
export {
  STATS_WINDOW_PRESETS,
  STATS_WINDOW_DEFAULT_DAYS,
  STATS_WINDOW_MAX_DAYS,
  STATS_WINDOW_EARLIEST_DATE,
  SMALL_SAMPLE_MIN_DECIDED,
} from '@devdigest/shared';

/** Run history and CI-tab history show the newest 20 runs, no pagination (decision Q24, CI-AC29). */
export const RUN_HISTORY_LIMIT = 20;

/** "Findings by severity" splits the nominal window into six equal consecutive parts (E5). */
export const SEVERITY_BUCKETS = 6;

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

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;
