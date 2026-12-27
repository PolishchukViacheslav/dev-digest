import { SLICE_PALETTE_SIZE } from "@/lib/agentStats";

/* Labels the server puts on breakdown slices it cannot name (server/src/modules/agent-stats/constants.ts).
   The client shows its own translated text for them. Keep in sync with the server constants. */
export const SERVER_UNKNOWN_MODEL_LABEL = "Unknown model";

/** Size of the cost-breakdown donuts (design §12). */
export const DONUT_SIZE = 120;

/** The "By agent" donut shows at most this many coloured slices: with more agents, the largest
 *  MAX_AGENT_SLICES - 1 and one "Other". Equals the number of non-grey slice colours, so no two
 *  slices share a colour and none looks like the grey deleted-agent slice. */
export const MAX_AGENT_SLICES = SLICE_PALETTE_SIZE;

/** Expanded-row sparkline size (design §12). */
export const ROW_SPARK = { w: 160, h: 34 } as const;

/** One placeholder per summary card while loading. */
export const SKELETON_CARDS = ["runs", "cost", "accept", "active"] as const;

/** Placeholder rows and donuts while loading. */
export const SKELETON_ROWS = ["a", "b", "c", "d"] as const;
export const SKELETON_DONUTS = ["agent", "model"] as const;

/** Sortable columns of the table; the value is what `?sort=` carries (APD-AC15, E14). */
export const SORT_KEYS = ["agent", "runs", "cost", "duration", "accept", "last"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const SORT_DIRS = ["asc", "desc"] as const;
export type SortDir = (typeof SORT_DIRS)[number];

export type TableSort = { sort: SortKey; dir: SortDir };

/** Accept rate, best first, until the user picks another column. */
export const DEFAULT_SORT: TableSort = { sort: "accept", dir: "desc" };

/** URL parameter names of the sort state; they sit next to the window's `days` / `from` / `to`. */
export const SORT_PARAM = "sort";
export const DIR_PARAM = "dir";

/** Direction a column starts with when first chosen: names A–Z, every figure biggest first. */
export const FIRST_DIR: Readonly<Record<SortKey, SortDir>> = {
  agent: "asc",
  runs: "desc",
  cost: "desc",
  duration: "desc",
  accept: "desc",
  last: "desc",
};
