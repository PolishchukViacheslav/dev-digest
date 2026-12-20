import type { Agent, AgentEstimate, PrMeta } from "@devdigest/shared";
import { UNREVIEWABLE_PR_STATUSES } from "../../constants";

/** A PR the dropdown can offer: it has a stored id, and is not stale, closed or merged. */
export type ReviewablePr = PrMeta & { id: string };

/** The active repository's PRs a review makes sense on, newest (highest number) first. */
export function reviewablePrs(prs: readonly PrMeta[] | undefined): ReviewablePr[] {
  return (prs ?? [])
    .filter(
      (p): p is ReviewablePr => !!p.id && !(UNREVIEWABLE_PR_STATUSES as readonly string[]).includes(p.status),
    )
    .sort((a, b) => b.number - a.number);
}

/** What the selected agents are expected to take: parallel, so the slowest sets the time, the costs add up. */
export interface RunEstimate {
  /** Longest mean duration among the selected agents with history (ms). */
  maxDurationMs: number;
  /** Sum of the mean costs that are known; null when none is. */
  costUsd: number | null;
}

/** An estimate over the selected agents, leaving out agents without history; null when none has any. */
export function estimateLine(
  selectedIds: readonly string[],
  estimates: readonly AgentEstimate[] | undefined,
): RunEstimate | null {
  const withHistory = (estimates ?? []).filter(
    (e) => selectedIds.includes(e.agent_id) && e.sample_runs > 0 && e.avg_duration_ms != null,
  );
  if (withHistory.length === 0) return null;
  const maxDurationMs = Math.max(...withHistory.map((e) => e.avg_duration_ms ?? 0));
  const costs = withHistory.map((e) => e.avg_cost_usd).filter((c): c is number => c != null);
  return { maxDurationMs, costUsd: costs.length > 0 ? costs.reduce((sum, c) => sum + c, 0) : null };
}

/** Which label the run button shows. */
export type RunLabel = { key: "select" } | { key: "one" } | { key: "many"; count: number };

export function runLabel(count: number): RunLabel {
  if (count <= 0) return { key: "select" };
  if (count === 1) return { key: "one" };
  return { key: "many", count };
}

/** Selected agent ids in list order: the explicit pick, else the ones the URL named, else every enabled agent. */
export function selectedAgentIds(
  enabled: readonly Agent[],
  picked: ReadonlySet<string> | null,
  preselected: readonly string[],
): string[] {
  const wanted = picked ?? (preselected.length > 0 ? new Set(preselected) : null);
  return enabled.filter((a) => (wanted ? wanted.has(a.id) : true)).map((a) => a.id);
}
