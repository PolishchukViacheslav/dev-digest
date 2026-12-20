/** Constants shared by the Multi-Agent Review page and its parts. */

/** The design's five agent colours; an agent keeps its colour by its position in the agent list. */
export const AGENT_PALETTE = ["#8b5cf6", "#14b8a6", "#f97316", "#ec4899", "#84cc16"] as const;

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
