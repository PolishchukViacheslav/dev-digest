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

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  runs: z.number().int(),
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
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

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

/** Body of `POST /memory/curator/apply`; 409 `memory_changed` when an entry changed after the dry run. */
export const CuratorApplyRequest = z.object({
  proposal_ids: z.array(z.string()),
  /** For conflicts: which side to archive. */
  archive_ids: z.array(z.string()).optional(),
  based_on_report_at: z.string(),
});
export type CuratorApplyRequest = z.infer<typeof CuratorApplyRequest>;
