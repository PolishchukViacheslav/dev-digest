/**
 * Shared number formatting for run cost + tokens (PR list, timeline, run drawer).
 * Pure functions — no i18n: the "—" placeholder is the only text and is universal.
 */

/** Placeholder for "no data" (failed/cancelled run, legacy row, unknown price). */
export const NO_VALUE = "—";

/** Decimal places of a cost of $1 or more (the design's CostBadge). */
const COST_DECIMALS_LARGE = 2;
/** Most decimal places of a cost under $1 (the design's CostBadge); trailing zeros are trimmed down to two. */
const COST_DECIMALS_SMALL = 3;

/**
 * USD cost like the design's CostBadge: `$1.50` from $1 up, under $1 up to three decimals with
 * trailing zeros trimmed to at least two (`$0.06`, `$0.014`, `$0.001`). A positive cost below the
 * smallest step shows `<$0.001` instead of a misleading `$0.00`. Null/undefined → `—`.
 */
export function formatCost(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return NO_VALUE;
  if (usd >= 1) return `$${usd.toFixed(COST_DECIMALS_LARGE)}`;
  const step = 10 ** -COST_DECIMALS_SMALL;
  if (usd > 0 && usd < step / 2) return `<$${step.toFixed(COST_DECIMALS_SMALL)}`;
  const fixed = usd.toFixed(COST_DECIMALS_SMALL);
  // 0.060 → 0.06, 0.014 stays; never fewer than two decimals.
  return `$${fixed.endsWith("0") ? fixed.slice(0, -1) : fixed}`;
}

/** One token count: integers under 1000 (`512`), otherwise `8.2K`. */
function formatTokenCount(n: number): string {
  if (n < 1000) return String(Math.round(n));
  return `${(n / 1000).toFixed(1)}K`;
}

/**
 * Token in→out summary, e.g. `8.2K→1.3K`. Small counts stay exact (`420→35`)
 * instead of rounding to `0k`. Either side missing → `—`.
 */
export function formatTokens(tokensIn: number | null | undefined, tokensOut: number | null | undefined): string {
  if (tokensIn == null || tokensOut == null) return NO_VALUE;
  return `${formatTokenCount(tokensIn)}→${formatTokenCount(tokensOut)}`;
}
