/** Constants shared by the Multi-Agent Review page and its parts. */

/** The design's five agent colours (red, amber, blue, violet, green); an agent keeps its colour by its position in the agent order. */
export const AGENT_PALETTE = ["#ef4444", "#f59e0b", "#3b82f6", "#8b5cf6", "#10b981"] as const;

/** Score thresholds of the Tabs view's tab score: at or above → green, at or above → amber, else red. */
export const SCORE_GOOD = 70;
export const SCORE_FAIR = 50;

/** Narrowest a column of the Columns view gets (px). */
export const COLUMN_MIN_WIDTH = 220;

/** Columns shown without horizontal scrolling. */
export const COLUMNS_BEFORE_SCROLL = 5;

/** How many past runs the "Recent runs" select lists (the API sends at most this many). */
export const RECENT_RUNS_LIMIT = 10;

/** The results layouts, as stored in `?view`. */
export const RESULT_VIEWS = ["columns", "tabs"] as const;
export type ResultView = (typeof RESULT_VIEWS)[number];
export const DEFAULT_VIEW: ResultView = "columns";

/** Run status shown in the Configure run → PR list: statuses that are not offered for a new review. */
export const UNREVIEWABLE_PR_STATUSES = ["stale", "closed", "merged"] as const;

/** Where the "No agents selected" call to action leads. */
export const AGENTS_HREF = "/agents";

/** Query parameters of the page. */
export const PARAM = {
  run: "run",
  new: "new",
  pr: "pr",
  agents: "agents",
  view: "view",
  trace: "trace",
} as const;
