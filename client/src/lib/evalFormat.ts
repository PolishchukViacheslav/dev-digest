/**
 * Pure formatting for eval metrics (tiles, run table, compare). Ratios are shown as integer
 * percentages and deltas are measured on those integers, the same rule as the server.
 */
import type { EvalMetrics, EvalRunSummary } from "@devdigest/shared";
import { NO_VALUE } from "./format";

/** 0.8234 → "82%"; null (unknown) → "—". */
export function formatPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return NO_VALUE;
  return `${Math.round(v * 100)}%`;
}

/** Percentage-point delta of the rounded integer percentages; null when either side is unknown. */
export function deltaPts(head: number | null | undefined, base: number | null | undefined): number | null {
  if (head == null || base == null) return null;
  return Math.round(head * 100) - Math.round(base * 100);
}

/** "▲ 4 pts" / "▼ 2 pts" / "± 0 pts": the text sign carries the meaning, not the colour. */
export function deltaLabel(pts: number): string {
  if (pts > 0) return `▲ ${pts} pts`;
  if (pts < 0) return `▼ ${Math.abs(pts)} pts`;
  return "± 0 pts";
}

/** "17/20" (passed of scored); no metrics → "—". */
export function passLabel(metrics: Pick<EvalMetrics, "passed" | "scored"> | null | undefined): string {
  if (!metrics) return NO_VALUE;
  return `${metrics.passed}/${metrics.scored}`;
}

/** Runs arrive newest first; a finished run is any run that is no longer `running`. */
function finishedRuns(runs: EvalRunSummary[]): EvalRunSummary[] {
  return runs.filter((r) => r.status !== "running");
}

export function latestFinished(runs: EvalRunSummary[]): EvalRunSummary | null {
  return finishedRuns(runs)[0] ?? null;
}

export function previousFinished(runs: EvalRunSummary[]): EvalRunSummary | null {
  return finishedRuns(runs)[1] ?? null;
}
