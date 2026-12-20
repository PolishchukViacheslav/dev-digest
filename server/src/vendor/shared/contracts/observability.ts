import { z } from 'zod';
import { Severity } from './findings.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of POST /pulls/:id/multi-agent-run
 *   - AgentColumn          one agent's column in the multi-agent view
 *   - Conflict / ConflictTake  where agents disagree on the same file:line
 *   - AgentStats           per-agent quality aggregates (GET /agents/:id/stats)
 *   - CuratorResult        the cross-session memory curator outcome
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

/** A finding as surfaced in a multi-agent column (subset of FindingRecord). */
export const AgentColumnFinding = z.object({
  id: z.string(),
  severity: Severity,
  category: z.string(),
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  kind: z.string().nullish(),
});
export type AgentColumnFinding = z.infer<typeof AgentColumnFinding>;

/** One agent's result column in the multi-agent review. */
export const AgentColumn = z.object({
  run_id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: z.enum(['done', 'failed', 'running']),
  verdict: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  findings: z.array(AgentColumnFinding),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** One agent's stance on a contended file:line. */
export const ConflictTake = z.object({
  agent_id: z.string(),
  persona: z.string(),
  /** Severity if the agent flagged it, or 'ignored' when it did not. */
  verdict: z.union([Severity, z.literal('ignored')]),
  note: z.string(),
});
export type ConflictTake = z.infer<typeof ConflictTake>;

/**
 * A conflict = a file:line that at least one agent flagged and at least one
 * other agent (that also reviewed) did NOT, OR where agents assigned divergent
 * severities. Computed from persisted findings; not stored.
 */
export const Conflict = z.object({
  file: z.string(),
  line: z.number().int(),
  title: z.string(),
  takes: z.array(ConflictTake),
});
export type Conflict = z.infer<typeof Conflict>;

/** Response of POST /pulls/:id/multi-agent-run and GET /pulls/:id/multi-agent. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int().nullish(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  total_duration_ms: z.number().int(),
  total_cost_usd: z.number().nullable(),
  columns: z.array(AgentColumn),
  conflicts: z.array(Conflict),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  window_days: z.number().int(),
  runs_local: z.number().int(),
  runs_ci: z.number().int(),
  runs: z.number().int(), // total runs
  last_run_at: z.string().nullable(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  avg_cost_prev_usd: z.number().nullable(),
  accept_rate_prev: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  runs_by_day: z.array(StatPoint),
  findings_by_week: z.array(
    z.object({
      label: z.string(), // w1..w6
      CRITICAL: z.number().int(),
      WARNING: z.number().int(),
      SUGGESTION: z.number().int(),
    }),
  ),
  findings_by_category: z.array(z.object({ category: z.string(), count: z.number().int() })),
  top_skills: z.array(z.object({ name: z.string(), share: z.number() })),
  top_memory: z.array(z.object({ text: z.string().max(120), share: z.number() })),
  task_count: z.number().int(),
  run_history: z.array(
    z.object({
      run_id: z.string(),
      ran_at: z.string(),
      source: z.enum(['local', 'ci']),
      repo: z.string().nullable(),
      pr_number: z.number().int().nullable(),
      tokens: z.number().int().nullable(),
      cost_usd: z.number().nullable(),
      findings_count: z.number().int().nullable(),
      status: z.string(),
    }),
  ),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

/** One row in the agent run history (used in Stats and Agent Performance). */
export const AgentRunRow = z.object({
  run_id: z.string(),
  ran_at: z.string(),
  source: z.enum(['local', 'ci']),
  repo: z.string().nullable(),
  pr_number: z.number().int().nullable(),
  tokens: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  findings_count: z.number().int().nullable(),
  status: z.string(),
});
export type AgentRunRow = z.infer<typeof AgentRunRow>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;

// ---------------------------------------------------------------------------
// Agent Performance page (GET /agent-performance)
// ---------------------------------------------------------------------------

/** One row in the Agent Performance table. */
export const AgentStatsRow = z.object({
  agent_id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  runs: z.number().int(),
  runs_local: z.number().int(),
  runs_ci: z.number().int(),
  avg_cost_usd: z.number().nullable(),
  avg_duration_ms: z.number().int().nullable(),
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  accept_rate_prev: z.number().nullable(),
  cost_usd_prev: z.number().nullable(),
  /** distinct (repository, PR) tasks reviewed in the period, local and CI (comparability caveat). */
  task_count: z.number().int(),
  last_run_at: z.string().nullable(),
  /** the agent's newest runs in the period (≤ 5, newest first) for the row expansion. */
  recent: z
    .array(
      z.object({
        ran_at: z.string(),
        duration_ms: z.number().int().nullable(),
        cost_usd: z.number().nullable(),
      }),
    )
    .max(5),
});
export type AgentStatsRow = z.infer<typeof AgentStatsRow>;

/** Summary and rows for Agent Performance page. */
export const AgentPerformance = z.object({
  window_days: z.number().int(),
  agents: z.array(AgentStatsRow),
  comparable: z.boolean(),
  shared_task_count: z.number().int(),
  runs_total: z.number().int(),
  cost_total_usd: z.number().nullable(),
  cost_total_prev_usd: z.number().nullable(),
  accept_rate_avg: z.number().nullable(),
  most_active_agent: z.object({
    agent_id: z.string(),
    name: z.string(),
    runs: z.number().int(),
    accept_rate: z.number().nullable(),
  }).nullable(),
  cost_by_agent: z.array(
    z.object({
      label: z.string(),
      usd: z.number(),
    }),
  ),
  cost_by_model: z.array(
    z.object({
      label: z.string(),
      usd: z.number(),
    }),
  ),
  cost_unknown_runs: z.number().int(),
  runs_by_day: z.array(StatPoint),
});
export type AgentPerformance = z.infer<typeof AgentPerformance>;
