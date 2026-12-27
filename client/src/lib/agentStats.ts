/* agentStats — pure helpers shared by the agent Stats tab, Agent Performance and the agent
   cards: accept rate, cost and duration formatting, and the stable agent colour. The time window
   lives in statsWindow.ts. No React, no I/O. */
import { SMALL_SAMPLE_MIN_DECIDED } from "@devdigest/shared";
import { NO_VALUE, formatCost } from "./format";

/** An accept rate at or above this share is shown green, below it amber (CI-AC35, design §12). */
export const ACCEPT_GOOD_THRESHOLD = 0.6;

const PURPLE = "#8b5cf6";
const PINK = "#ec4899";
const TEAL = "#14b8a6";

/** The grey tile colour: a donut never uses it for a named slice (grey means "unnamed"). */
export const GREY_TILE_COLOR = "var(--info)";

/** Tile colours for agents (decision Q18). Design tokens first, then three extra hues. */
const AGENT_PALETTE = [
  "var(--crit)",
  "var(--warn)",
  "var(--accent)",
  "var(--ok)",
  PURPLE,
  PINK,
  TEAL,
  GREY_TILE_COLOR,
] as const;

/** Number of distinct agent colours. */
export const PALETTE_SIZE = AGENT_PALETTE.length;

/** Colours for the slices of a breakdown donut: the agent palette without `--info`, which is a
 *  grey (#6b7280) next to the `--text-muted` of unnamed slices (deleted agent, unknown model), so
 *  grey always means "unnamed" in a donut. */
const SLICE_PALETTE = AGENT_PALETTE.filter((c) => c !== GREY_TILE_COLOR);

/** Number of distinct, non-grey slice colours. */
export const SLICE_PALETTE_SIZE = SLICE_PALETTE.length;

/** Colour of the n-th named slice of a breakdown donut (never grey). */
export function sliceColor(index: number): string {
  return SLICE_PALETTE[index % SLICE_PALETTE.length] ?? "var(--accent)";
}

/** Bar colour of "Most-pulled memory" (design §9). */
export const MEMORY_BAR_COLOR = PURPLE;

/** Category → donut colour (design §9); other categories take the palette in order. */
export const CATEGORY_COLOR: Readonly<Record<string, string>> = {
  security: "var(--crit)",
  bug: "var(--warn)",
  perf: PURPLE,
  style: "var(--accent)",
  test: "var(--ok)",
};

/** Findings someone accepted or dismissed in the studio: the accept rate's denominator. */
export function decidedOf(accepted: number, dismissed: number): number {
  return accepted + dismissed;
}

/** One to four decided findings: a rate exists but is too thin to trust. No decided finding is not a
 *  small sample, it has no rate at all (shown as "—"). */
export function isSmallSample(decided: number): boolean {
  return decided >= 1 && decided < SMALL_SAMPLE_MIN_DECIDED;
}

/** accepted ÷ (accepted + dismissed); null when nothing was decided in the studio. */
export function acceptRateOf(accepted: number, dismissed: number): number | null {
  const decided = decidedOf(accepted, dismissed);
  return decided === 0 ? null : accepted / decided;
}

/** 0..1 → whole percent. */
export function toPercent(rate: number): number {
  return Math.round(rate * 100);
}

/** Green at ≥ 60 %, amber below. */
export function acceptColor(rate: number): string {
  return rate >= ACCEPT_GOOD_THRESHOLD ? "var(--ok)" : "var(--warn)";
}

/** A USD amount in the app-wide cost format (`formatCost`); null (unknown cost) → `—`, never `$0`. */
export function formatUsd(usd: number | null | undefined): string {
  return formatCost(usd);
}

/** Decimals of a cost under $1 in a column of costs. */
const COLUMN_COST_DECIMALS = 3;

/** A USD amount for a column of costs: under $1 always three decimals (`$0.020`, `$0.027`), so the
 *  figures line up and read at the same precision; otherwise as `formatUsd` (`$1.50`, `<$0.001`, `—`). */
export function formatUsdColumn(usd: number | null | undefined): string {
  const plain = formatUsd(usd);
  if (usd == null || !Number.isFinite(usd) || usd <= 0 || usd >= 1 || plain.startsWith("<")) return plain;
  const fixed = usd.toFixed(COLUMN_COST_DECIMALS);
  return fixed.startsWith("1") ? plain : `$${fixed}`;
}

/** Signed change of a cost: `-$0.01`, `+$1.20`, `$0.00`. */
export function formatUsdDelta(delta: number): string {
  if (delta === 0) return formatUsd(0);
  return `${delta < 0 ? "-" : "+"}${formatUsd(Math.abs(delta))}`;
}

/** Change against the previous period, or null when either side is unknown. */
export function costDelta(current: number | null, previous: number | null): number | null {
  return current == null || previous == null ? null : current - previous;
}

/** A lower cost is green, a higher cost red, no change muted (decision Q25, both screens). */
export function costDeltaColor(delta: number): string {
  if (delta < 0) return "var(--ok)";
  if (delta > 0) return "var(--crit)";
  return "var(--text-muted)";
}

/** Milliseconds → seconds with one decimal (`6.2`); null → `—`. */
export function formatSeconds(ms: number | null | undefined): string {
  return ms == null || !Number.isFinite(ms) ? NO_VALUE : (ms / 1000).toFixed(1);
}

/** Mean of the known values, or null when there are none (unknown values are never 0). */
export function meanOfKnown(values: Array<number | null>): number | null {
  const known = values.filter((v): v is number => v != null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0) / known.length;
}

/** A stable colour per agent id (FNV-1a hash into the palette), so an agent keeps its colour. */
export function agentColor(agentId: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < agentId.length; i++) {
    hash ^= agentId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return paletteColor(hash >>> 0);
}

/** Palette colour for the n-th slice of a breakdown without its own colour. */
export function paletteColor(index: number): string {
  return AGENT_PALETTE[index % AGENT_PALETTE.length] ?? "var(--accent)";
}

/** A tinted tile background for a colour (works with CSS variables). */
export function tint(color: string): string {
  return `color-mix(in srgb, ${color} 12%, transparent)`;
}
