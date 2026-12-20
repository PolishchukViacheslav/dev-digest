/* Labels the server puts on breakdown slices it cannot name (server/src/modules/agent-stats/constants.ts).
   The client shows its own translated text for them. Keep in sync with the server constants. */
export const SERVER_DELETED_AGENT_LABEL = "Deleted agent";
export const SERVER_UNKNOWN_MODEL_LABEL = "Unknown model";

/** Size of the cost-breakdown donuts (design §12). */
export const DONUT_SIZE = 120;

/** Expanded-row sparkline size (design §12). */
export const ROW_SPARK = { w: 160, h: 34 } as const;

/** One placeholder per summary card while loading. */
export const SKELETON_CARDS = ["runs", "cost", "accept", "active"] as const;
