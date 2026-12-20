/** Constants for FindingCard. */

/** Severity → CSS colour token. */
export const SEV_COLOR: Record<string, string> = {
  CRITICAL: "var(--crit)",
  WARNING: "var(--warn)",
  SUGGESTION: "var(--sugg)",
  INFO: "var(--info)",
};

/** Fallback colour for an unknown severity. */
export const SEV_COLOR_FALLBACK = "var(--text-muted)";

/** Learn dialog: the confidence the entry starts with (percent). */
export const LEARN_DEFAULT_CONFIDENCE_PCT = 90;

/** Learn dialog: longest entry text the API accepts (`LearnRequest.content`). */
export const LEARN_CONTENT_MAX = 2000;
