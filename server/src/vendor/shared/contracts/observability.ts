import { z } from 'zod';
import { Severity } from './findings.js';
import { MemorySource } from './knowledge.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        GET /multi-agent-runs/:id (created by POST /pulls/:id/review with `agentIds`)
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
  status: z.enum(['running', 'done', 'failed', 'cancelled']),
  /** Failure reason when status is 'failed'. */
  error: z.string().nullable(),
  verdict: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  findings: z.array(AgentColumnFinding),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** One agent's stance on a contended finding group. */
export const ConflictTake = z.object({
  agent_id: z.string(),
  /** The agent's name. */
  persona: z.string(),
  /**
   * Severity if the agent flagged it, 'ignored' when it finished without flagging it,
   * 'no_result' when it failed or was cancelled.
   */
  verdict: z.union([Severity, z.literal('ignored'), z.literal('no_result')]),
  note: z.string(),
  /** The agent's own findings in this group (attribution is never changed by grouping). */
  finding_ids: z.array(z.string()),
});
export type ConflictTake = z.infer<typeof ConflictTake>;

/**
 * A finding group: findings of different agents in the same file whose line ranges
 * overlap and whose substance is similar (deterministic rule, no model call).
 * Computed from persisted findings; not stored.
 */
export const Conflict = z.object({
  file: z.string(),
  line: z.number().int(),
  end_line: z.number().int(),
  title: z.string(),
  takes: z.array(ConflictTake),
  /** False only when every finished agent flagged the group with the same severity. */
  divergent: z.boolean(),
});
export type Conflict = z.infer<typeof Conflict>;

/** Overall state of a multi-agent run, derived from its agent runs. */
export const MultiAgentRunStatus = z.enum(['running', 'done', 'partial', 'failed']);
export type MultiAgentRunStatus = z.infer<typeof MultiAgentRunStatus>;

/** Response of GET /multi-agent-runs/:id. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int().nullish(),
  pr_title: z.string(),
  repo_id: z.string(),
  repo_full_name: z.string(),
  ran_at: z.string(),
  status: MultiAgentRunStatus,
  agent_count: z.number().int(),
  /** Wall-clock from start to the last agent's end (elapsed while running). */
  total_duration_ms: z.number().int(),
  /** Sum of the known child costs; null when none is known. */
  total_cost_usd: z.number().nullable(),
  /** False when at least one child cost is unknown, so the total is a lower bound. */
  cost_complete: z.boolean(),
  columns: z.array(AgentColumn),
  conflicts: z.array(Conflict),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** One row of the recent multi-agent runs list (`GET /multi-agent-runs`, max 10, newest first). */
export const MultiAgentRunSummary = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int().nullish(),
  pr_title: z.string(),
  repo_full_name: z.string(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  status: MultiAgentRunStatus,
});
export type MultiAgentRunSummary = z.infer<typeof MultiAgentRunSummary>;

/** Average duration and cost of an agent's last finished runs (`GET /agent-estimates`). */
export const AgentEstimate = z.object({
  agent_id: z.string(),
  avg_duration_ms: z.number().int().nullable(),
  avg_cost_usd: z.number().nullable(),
  /** How many finished runs the averages are based on (0-10); 0 means both averages are null. */
  sample_runs: z.number().int().min(0).max(10),
});
export type AgentEstimate = z.infer<typeof AgentEstimate>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

/** Window presets, default and cap (shared so client and server cannot drift). */
export const STATS_WINDOW_PRESETS = [1, 7, 30, 90] as const;
export const STATS_WINDOW_DEFAULT_DAYS = 30;
export const STATS_WINDOW_MAX_DAYS = 366;
/** No window may start before this date: earlier years cannot be stored as timestamps. */
export const STATS_WINDOW_EARLIEST_DATE = '1970-01-01';
/** A finding set with fewer decided findings than this is a small sample. */
export const SMALL_SAMPLE_MIN_DECIDED = 5;

/**
 * Query of GET /agent-performance and GET /agents/:id/stats. Format level only:
 * the range rules (from <= to <= today, <= 366 days, one of days XOR from+to)
 * are applied by the server's window parser, which answers 400 `invalid_window`.
 */
export const StatsWindowQuery = z.object({
  days: z.enum(['1', '7', '30', '90']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type StatsWindowQuery = z.infer<typeof StatsWindowQuery>;

/** The resolved window, echoed by both endpoints. */
export const StatsWindow = z.object({
  kind: z.enum(['preset', 'custom']),
  preset_days: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)]).nullable(),
  days: z.number().int().min(1).max(STATS_WINDOW_MAX_DAYS),
  from: z.string(),
  to: z.string(),
  start: z.string(),
  /** Exclusive; the request time when `ends_now`, else `to` + 1 day 00:00 UTC. */
  end: z.string(),
  ends_now: z.boolean(),
  previous_start: z.string(),
  series_unit: z.enum(['hour', 'day', 'week']),
});
export type StatsWindow = z.infer<typeof StatsWindow>;

/** Where a model call's cost figure came from (stored on a run). */
export const CostSource = z.enum(['provider', 'estimate']);
export type CostSource = z.infer<typeof CostSource>;

/** As served: `unrecorded` = a known cost with no stored source; null = the cost is unknown. */
export const RunCostSource = z.enum(['provider', 'estimate', 'unrecorded']);
export type RunCostSource = z.infer<typeof RunCostSource>;

export const CostSummary = z.object({
  /** Sum of known costs; null when none is known. */
  total_usd: z.number().min(0).nullable(),
  /** total / runs_with_cost. */
  avg_usd: z.number().min(0).nullable(),
  billed_usd: z.number().min(0),
  /** Price book + source not recorded. */
  estimated_usd: z.number().min(0),
  runs_with_cost: z.number().int(),
  runs_billed: z.number().int(),
  runs_estimated: z.number().int(),
  /** Subset of runs_estimated. */
  runs_source_unrecorded: z.number().int(),
  runs_without_cost: z.number().int(),
  basis: z.enum(['billed', 'estimated', 'mixed', 'none']),
});
export type CostSummary = z.infer<typeof CostSummary>;

export const SeverityBucket = z.object({
  start: z.string(),
  end: z.string(),
  /** The bucket contains now. */
  in_progress: z.boolean(),
  /** The bucket starts after now. */
  upcoming: z.boolean(),
  CRITICAL: z.number().int(),
  WARNING: z.number().int(),
  SUGGESTION: z.number().int(),
});
export type SeverityBucket = z.infer<typeof SeverityBucket>;

/** One bucket of a runs series (`series_unit`). */
export const SeriesPoint = z.object({ start: z.string(), value: z.number().int() });
export type SeriesPoint = z.infer<typeof SeriesPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  /** Equals `window.days`. */
  window_days: z.number().int(),
  window: StatsWindow,
  /** The agent's earliest stored run; null when it has none. */
  data_since: z.string().nullable(),
  /** True when fewer than SMALL_SAMPLE_MIN_DECIDED findings are decided. */
  small_sample: z.boolean(),
  runs_local: z.number().int(),
  runs_ci: z.number().int(),
  runs: z.number().int(), // total runs
  last_run_at: z.string().nullable(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  /** Undecided findings. */
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  /** Equals `cost.total_usd`. */
  total_cost_usd: z.number().nullable(),
  /** Equals `cost.avg_usd`. */
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  avg_cost_prev_usd: z.number().nullable(),
  accept_rate_prev: z.number().nullable(),
  cost: CostSummary,
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  runs_series: z.array(SeriesPoint),
  /** Six buckets splitting the window. */
  findings_by_bucket: z.array(SeverityBucket).length(6),
  findings_by_category: z.array(z.object({ category: z.string(), count: z.number().int() })),
  top_skills: z.array(z.object({ name: z.string(), share: z.number() })),
  top_memory: z.array(z.object({ text: z.string().max(120), share: z.number() })),
  task_count: z.number().int(),
  /** The newest <= 20 runs in the window. */
  run_history: z.array(
    z.object({
      run_id: z.string(),
      ran_at: z.string(),
      source: z.enum(['local', 'ci']),
      repo: z.string().nullable(),
      pr_number: z.number().int().nullable(),
      tokens: z.number().int().nullable(),
      cost_usd: z.number().nullable(),
      cost_source: RunCostSource.nullable(),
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
  cost_source: RunCostSource.nullable(),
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

/** Why the curator proposes touching entries. */
export const CuratorReason = z.enum(['duplicate', 'stale', 'conflict']);
export type CuratorReason = z.infer<typeof CuratorReason>;

/** One change the curator proposes; nothing is applied by a dry run. */
export const CuratorProposal = z.object({
  id: z.string(),
  reason: CuratorReason,
  action: z.enum(['merge', 'archive']),
  entry_ids: z.array(z.string()),
  /** Merge only: the text of the entry that would be kept. */
  merged_content: z.string().optional(),
  similarity: z.number().optional(),
  /** Provenance of the affected entries, so the owner can judge the proposal. */
  sources: z.array(MemorySource),
});
export type CuratorProposal = z.infer<typeof CuratorProposal>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  proposals: z.array(CuratorProposal),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
  /** Server time of the dry run; the client echoes it back as `based_on_report_at`. */
  generated_at: z.string(),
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
  cost: CostSummary,
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  accept_rate_prev: z.number().nullable(),
  /** Decided findings of the previous span (hides the trend arrow on a small sample). */
  decided_prev: z.number().int(),
  small_sample: z.boolean(),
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
        cost_source: RunCostSource.nullable(),
      }),
    )
    .max(5),
});
export type AgentStatsRow = z.infer<typeof AgentStatsRow>;

/** Summary and rows for Agent Performance page. */
export const AgentPerformance = z.object({
  /** Equals `window.days`. */
  window_days: z.number().int(),
  window: StatsWindow,
  /** Workspace's earliest stored run; null when there is none. */
  data_since: z.string().nullable(),
  agent_count: z.number().int(),
  /** Runs whose agent was deleted (included in `runs_total`). */
  deleted_agent_runs: z.number().int(),
  agents: z.array(AgentStatsRow),
  comparable: z.boolean(),
  shared_task_count: z.number().int(),
  runs_total: z.number().int(),
  runs_series: z.array(SeriesPoint),
  /** Equals `cost.total_usd`. */
  cost_total_usd: z.number().nullable(),
  cost_total_prev_usd: z.number().nullable(),
  cost: CostSummary,
  /** Pooled over all studio findings in the window, deleted agents included. */
  totals: z.object({
    accepted: z.number().int(),
    dismissed: z.number().int(),
    undecided: z.number().int(),
    decided: z.number().int(),
    accept_rate: z.number().min(0).max(1).nullable(),
    small_sample: z.boolean(),
  }),
  /** Equals `totals.accept_rate`. */
  accept_rate_avg: z.number().nullable(),
  most_active_agent: z
    .object({
      agent_id: z.string(),
      name: z.string(),
      runs: z.number().int(),
      accepted: z.number().int(),
      dismissed: z.number().int(),
      accept_rate: z.number().nullable(),
      small_sample: z.boolean(),
    })
    .nullable(),
  cost_by_agent: z.array(
    z.object({
      /** null = deleted agents. */
      agent_id: z.string().nullable(),
      label: z.string(),
      usd: z.number(),
      billed_usd: z.number(),
      estimated_usd: z.number(),
    }),
  ),
  cost_by_model: z.array(
    z.object({
      label: z.string(),
      usd: z.number(),
      billed_usd: z.number(),
      estimated_usd: z.number(),
    }),
  ),
  /** Equals `cost.runs_without_cost`. */
  cost_unknown_runs: z.number().int(),
});
export type AgentPerformance = z.infer<typeof AgentPerformance>;
/** Body of `POST /memory/curator/apply`; 409 `memory_changed` when an entry changed after the dry run. */
export const CuratorApplyRequest = z.object({
  proposal_ids: z.array(z.string()),
  /** For conflicts: which side to archive. */
  archive_ids: z.array(z.string()).optional(),
  based_on_report_at: z.string(),
});
export type CuratorApplyRequest = z.infer<typeof CuratorApplyRequest>;
