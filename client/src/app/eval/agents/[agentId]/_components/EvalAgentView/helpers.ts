import type { EvalRunSummary } from "@devdigest/shared";

/** Max finished runs drawn in the trend (EP-AC29). */
export const TREND_MAX_RUNS = 20;

/** Local date + time of a run start; shared by the table and the checkbox labels. */
export function formatStarted(iso: string): string {
  return new Date(iso).toLocaleString();
}

/** Finished runs with metrics, oldest → newest, capped at the newest TREND_MAX_RUNS. */
export function trendRuns(runs: EvalRunSummary[]): EvalRunSummary[] {
  return runs
    .filter((r) => r.status !== "running" && r.metrics)
    .slice(0, TREND_MAX_RUNS)
    .reverse();
}

/** "1m 05s" / "12s" / "—" for a duration in ms. */
export function formatDuration(ms: number | null): string | null {
  if (ms == null) return null;
  const sec = Math.round(ms / 1000);
  return sec >= 60 ? `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s` : `${sec}s`;
}
