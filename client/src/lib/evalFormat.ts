/**
 * Pure formatting for eval metrics (tiles, run table, compare). Ratios are shown as integer
 * percentages and deltas are measured on those integers, the same rule as the server.
 */
import type { EvalExpectation, EvalExpectationType, EvalMetrics, EvalRunSummary } from "@devdigest/shared";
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

/** "12" for a one-line range, "10-12" otherwise. */
export function formatLineRange(start: number, end: number): string {
  return start === end ? `${start}` : `${start}-${end}`;
}

/** Kept findings a case expects at its location: must_find at least 1, must_not_flag none. */
export const EXPECTED_FINDINGS = { must_find: 1, must_not_flag: 0 } as const satisfies Record<
  EvalExpectationType,
  number
>;

/** Duration of one case run: "1.8s" under 10 s, "42s" under a minute, "1m 05s" above. */
export function formatCaseDuration(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const sec = Math.round(ms / 1000);
  return sec >= 60 ? `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s` : `${sec}s`;
}

/** Cost of one case run to the cent: "$0.02"; above 0 but under a cent "<$0.01"; unknown (null) "—". */
export function formatCaseCost(usd: number | null): string {
  if (usd == null || !Number.isFinite(usd)) return NO_VALUE;
  if (usd > 0 && usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

/** Values of the `eval.common.expected.<type>` message ("expected ≥ 1 finding at a.ts:12, got 1"). */
export function expectedValues(
  e: Pick<EvalExpectation, "type" | "file" | "start_line" | "end_line">,
  got: number,
): { n: number; file: string; lines: string; count: number } {
  return { n: EXPECTED_FINDINGS[e.type], file: e.file, lines: formatLineRange(e.start_line, e.end_line), count: got };
}
