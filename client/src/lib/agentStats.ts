/* agentStats — pure helpers shared by the agent Stats tab, Agent Performance and the agent
   cards: periods, accept rate, cost and duration formatting, and the stable agent colour.
   No React, no I/O. Definitions follow specs/export-to-ci.md (decisions Q5, Q14, Q18, Q25). */
import { NO_VALUE } from "./format";

/** Selectable periods in days (decision Q14). */
export const STATS_PERIODS = [7, 30, 90] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];

/** Agent Performance opens on 30 days (Q14). */
export const DEFAULT_PERFORMANCE_PERIOD: StatsPeriod = 30;

/** The Stats tab and the agent cards always cover the last 30 days (Q14, CI-AC27, CI-AC35). */
export const RECENT_PERIOD: StatsPeriod = 30;

/** An accept rate at or above this share is shown green, below it amber (CI-AC35, design §12). */
export const ACCEPT_GOOD_THRESHOLD = 0.6;

/** Below this a cost shows as `<$0.00001` instead of an exponent. */
const SMALLEST_COST = 0.00001;

const PURPLE = "#8b5cf6";
const PINK = "#ec4899";
const TEAL = "#14b8a6";

/** Tile colours for agents (decision Q18). Design tokens first, then three extra hues. */
const AGENT_PALETTE = [
  "var(--crit)",
  "var(--warn)",
  "var(--accent)",
  "var(--ok)",
  PURPLE,
  PINK,
  TEAL,
  "var(--info)",
] as const;

/** Number of distinct agent colours. */
export const PALETTE_SIZE = AGENT_PALETTE.length;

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

/** `?days=` → a known period, anything else → the default (30). */
export function parseStatsPeriod(raw: string | null | undefined): StatsPeriod {
  const n = Number(raw);
  return (STATS_PERIODS as readonly number[]).includes(n) ? (n as StatsPeriod) : DEFAULT_PERFORMANCE_PERIOD;
}

/** accepted ÷ (accepted + dismissed); null when nothing was triaged in the studio (CI-AC26, Q5). */
export function acceptRateOf(accepted: number, dismissed: number): number | null {
  const triaged = accepted + dismissed;
  return triaged === 0 ? null : accepted / triaged;
}

/** 0..1 → whole percent. */
export function toPercent(rate: number): number {
  return Math.round(rate * 100);
}

/** Green at ≥ 60 %, amber below. */
export function acceptColor(rate: number): string {
  return rate >= ACCEPT_GOOD_THRESHOLD ? "var(--ok)" : "var(--warn)";
}

/**
 * A non-negative USD amount: `$8.74`, `$0.04`; amounts under a cent keep two significant digits
 * (`$0.00042`) so cheap models don't read as free. Null (unknown cost) → `—`, never `$0`.
 */
export function formatUsd(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return NO_VALUE;
  if (usd === 0) return "$0.00";
  if (usd >= 0.01) return `$${usd.toFixed(2)}`;
  if (usd < SMALLEST_COST) return `<$${SMALLEST_COST.toFixed(5)}`;
  return `$${Number(usd.toPrecision(2))}`;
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
