import type {
  AgentColumn,
  AgentColumnFinding,
  MultiAgentRun,
  MultiAgentRunStatus,
  MultiAgentRunSummary,
} from '@devdigest/shared';
import { groupFindings, type GroupFinding } from './finding-groups.js';

/**
 * Derived state of a multi-agent run: status, wall-clock, cost and the result columns. Pure; the
 * clock is passed in. All of it is computed on read from the agent runs, nothing is stored.
 */

export type RunStatus = AgentColumn['status'];

/** One agent run of the multi-run with its review, as the repository reads it. */
export interface RunFact {
  run_id: string;
  agent_id: string;
  agent_name: string;
  provider: string | null;
  model: string | null;
  /** Raw status column; anything unknown reads as still running. */
  status: string | null;
  error: string | null;
  /** When the run was created (ISO), the start of its wall-clock. */
  ran_at: string | null;
  duration_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  verdict: string | null;
  score: number | null;
  summary: string | null;
  findings: AgentColumnFinding[];
}

export function normalizeStatus(raw: string | null): RunStatus {
  return raw === 'done' || raw === 'failed' || raw === 'cancelled' ? raw : 'running';
}

/** running if any run is running; done if all are done; failed if none is done; else partial. */
export function deriveStatus(statuses: readonly RunStatus[]): MultiAgentRunStatus {
  if (statuses.some((s) => s === 'running')) return 'running';
  const done = statuses.filter((s) => s === 'done').length;
  if (statuses.length > 0 && done === statuses.length) return 'done';
  if (done === 0) return 'failed';
  return 'partial';
}

/**
 * Wall-clock from the multi-run's start to the last agent's end; while any agent is running it is
 * the time elapsed so far.
 */
export function totalDurationMs(startedAt: Date, runs: readonly RunFact[], now: Date): number {
  const start = startedAt.getTime();
  if (runs.some((r) => normalizeStatus(r.status) === 'running')) return Math.max(0, now.getTime() - start);
  let end = start;
  for (const r of runs) {
    const ranAt = r.ran_at ? new Date(r.ran_at).getTime() : start;
    end = Math.max(end, ranAt + (r.duration_ms ?? 0));
  }
  return Math.max(0, end - start);
}

/** Sum of the known run costs (null when none is known) and whether every cost is known. */
export function totalCost(runs: readonly RunFact[]): { total_cost_usd: number | null; cost_complete: boolean } {
  const known = runs.flatMap((r) => (r.cost_usd == null ? [] : [r.cost_usd]));
  return {
    total_cost_usd: known.length === 0 ? null : known.reduce((s, c) => s + c, 0),
    cost_complete: runs.every((r) => r.cost_usd != null),
  };
}

/** One column per agent run, in the order given (agent-run creation order). */
export function buildColumns(runs: readonly RunFact[]): AgentColumn[] {
  return runs.map((r) => {
    const status = normalizeStatus(r.status);
    return {
      run_id: r.run_id,
      agent_id: r.agent_id,
      agent_name: r.agent_name,
      provider: r.provider,
      model: r.model,
      status,
      error: status === 'failed' || status === 'cancelled' ? r.error : null,
      verdict: r.verdict,
      score: r.score,
      summary: r.summary,
      duration_ms: r.duration_ms,
      tokens_in: r.tokens_in,
      tokens_out: r.tokens_out,
      cost_usd: r.cost_usd,
      findings: r.findings,
    };
  });
}

/** A multi-agent run as the repository reads it: the parent, its agent runs (creation order) and their findings. */
export interface MultiRunAggregate {
  id: string;
  pr_id: string;
  pr_number: number | null;
  pr_title: string;
  repo_id: string;
  repo_full_name: string;
  ran_at: Date;
  runs: RunFact[];
  findings: GroupFinding[];
}

/** A row of the recent-runs list as the repository reads it. */
export interface MultiRunListRow {
  id: string;
  pr_id: string;
  pr_number: number | null;
  pr_title: string;
  repo_full_name: string;
  ran_at: Date;
  statuses: RunStatus[];
}

/** The `GET /multi-agent-runs/:id` response: columns, totals and the finding groups. */
export function composeMultiRun(agg: MultiRunAggregate, now: Date): MultiAgentRun {
  const columns = buildColumns(agg.runs);
  const roster = agg.runs.map((r) => ({
    run_id: r.run_id,
    agent_id: r.agent_id,
    agent_name: r.agent_name,
    status: normalizeStatus(r.status),
  }));
  return {
    id: agg.id,
    pr_id: agg.pr_id,
    pr_number: agg.pr_number,
    pr_title: agg.pr_title,
    repo_id: agg.repo_id,
    repo_full_name: agg.repo_full_name,
    ran_at: agg.ran_at.toISOString(),
    status: deriveStatus(columns.map((c) => c.status)),
    agent_count: agg.runs.length,
    total_duration_ms: Math.round(totalDurationMs(agg.ran_at, agg.runs, now)),
    ...totalCost(agg.runs),
    columns,
    conflicts: groupFindings(agg.findings, roster),
  };
}

/** One row of `GET /multi-agent-runs`. */
export function summarizeMultiRun(row: MultiRunListRow): MultiAgentRunSummary {
  return {
    id: row.id,
    pr_id: row.pr_id,
    pr_number: row.pr_number,
    pr_title: row.pr_title,
    repo_full_name: row.repo_full_name,
    ran_at: row.ran_at.toISOString(),
    agent_count: row.statuses.length,
    status: deriveStatus(row.statuses),
  };
}
