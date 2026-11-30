import type { RunSummary } from "@devdigest/shared";

/** What the run-status live region says (FindingsTab), before translation. */
export type RunAnnouncement =
  | { kind: "running"; agents: number }
  | { kind: "finished"; findings: number }
  | { kind: "cancelled" }
  | { kind: "failed" };

/**
 * The run-status line for screen readers: "running" while runs are live; once none is live, how the
 * runs watched on this page ended. `null` (say nothing) while nothing was watched, or until the run
 * history shows every watched run settled.
 */
export function runAnnouncement(
  liveRunIds: string[],
  watchedRunIds: string[],
  runs: RunSummary[] | undefined,
): RunAnnouncement | null {
  if (liveRunIds.length > 0) return { kind: "running", agents: liveRunIds.length };
  if (watchedRunIds.length === 0) return null;
  const watched = (runs ?? []).filter((r) => watchedRunIds.includes(r.run_id));
  if (watched.length < watchedRunIds.length || watched.some((r) => r.status === "running")) return null;
  if (watched.some((r) => r.status === "failed")) return { kind: "failed" };
  if (watched.every((r) => r.status === "cancelled")) return { kind: "cancelled" };
  return { kind: "finished", findings: watched.reduce((n, r) => n + (r.findings_count ?? 0), 0) };
}
