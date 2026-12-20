import { z } from 'zod';
import { Severity } from './findings.js';
import { MemoryKind, MemoryScope } from './knowledge.js';

/**
 * Run trace. The ENTIRE trace of one run is persisted as a SINGLE
 * jsonb document in `run_traces` (not per-row). Live events stream via SSE
 * during the run; the full log is written once on completion.
 */

export const RunEventKind = z.enum(['info', 'tool', 'result', 'error']);
export type RunEventKind = z.infer<typeof RunEventKind>;

/** A single live-log line. `t` = elapsed timestamp string (e.g. "00.31"). */
export const RunLogLine = z.object({
  t: z.string(),
  kind: RunEventKind,
  msg: z.string(),
});
export type RunLogLine = z.infer<typeof RunLogLine>;

/** SSE payload streamed on `/runs/:id/events`. */
export const RunEvent = z.object({
  runId: z.string(),
  seq: z.number().int(),
  kind: RunEventKind,
  msg: z.string(),
  t: z.string(),
  data: z.unknown().optional(),
});
export type RunEvent = z.infer<typeof RunEvent>;

export const ToolCall = z.object({
  tool: z.string(),
  args: z.string(),
  meta: z.string().nullish(),
  ms: z.number().int(),
});
export type ToolCall = z.infer<typeof ToolCall>;

export const PromptAssembly = z.object({
  system: z.string(),
  skills: z.string().nullish(),
  memory: z.string().nullish(),
  specs: z.string().nullish(),
  /** Callers-of-changed-symbols digest (T1.3); null when absent. */
  callers: z.string().nullish(),
  /** Repo skeleton / map (T3); null when absent. Enables per-slot token
      attribution in the run trace. */
  repo_map: z.string().nullish(),
  /** PR author's description/body (truncated); null when absent. */
  pr_description: z.string().nullish(),
  user: z.string(),
});
export type PromptAssembly = z.infer<typeof PromptAssembly>;

export const SpecReadStatus = z.enum([
  'used',
  'truncated',
  'skipped_missing',
  'over_budget',
  'unreadable',
]);
export type SpecReadStatus = z.infer<typeof SpecReadStatus>;

/** One project-context document considered for a run. tokens = estimated tokens injected (0 when skipped). */
export const SpecRead = z.object({
  path: z.string(),
  tokens: z.number().int().min(0),
  status: SpecReadStatus,
});
export type SpecRead = z.infer<typeof SpecRead>;

export const MemoryPulled = z.object({
  /** Memory entry id, scope and kind: optional so traces stored before memory selection keep parsing. */
  id: z.string().optional(),
  scope: MemoryScope.optional(),
  kind: MemoryKind.optional(),
  pr: z.number().int().nullish(),
  text: z.string(),
});
export type MemoryPulled = z.infer<typeof MemoryPulled>;

export const RunStats = z.object({
  duration_ms: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  findings: z.number().int(),
  grounding: z.string(),
  // USD cost of the run; null when unknown (failed/cancelled/no price).
  // nullish: traces persisted before cost tracking have no field at all.
  cost_usd: z.number().nullish(),
});
export type RunStats = z.infer<typeof RunStats>;

/** The single-document trace stored in `run_traces.trace`. */
export const RunTrace = z.object({
  config: z.object({
    agent: z.string(),
    version: z.string().nullish(),
    provider: z.string().nullish(),
    model: z.string(),
    pr: z.number().int().nullish(),
    source: z.enum(['local', 'ci']).default('local'),
    commit_sha: z.string().nullish(),
    config_sha: z.string().nullish(),
    runner_version: z.string().nullish(),
    dependencies: z.record(z.string()).nullish(),
    repository: z.string().nullish(),
    actions_run_url: z.string().nullish(),
  }),
  stats: RunStats,
  prompt_assembly: PromptAssembly,
  tool_calls: z.array(ToolCall),
  raw_output: z.string(),
  memory_pulled: z.array(MemoryPulled),
  // Legacy traces stored plain path strings; keep them parsing.
  specs_read: z.array(z.union([SpecRead, z.string()])),
  log: z.array(RunLogLine),
  // The fields below are optional: traces stored before they existed keep parsing.
  /** Estimated tokens per prompt block (system, skills, memory, specs, repo_map, callers, pr_description, user). */
  prompt_tokens: z.record(z.string(), z.number().int().min(0)).optional(),
  /** One entry per model call (one per diff chunk). cost_usd is null when the price is unknown. */
  calls: z
    .array(
      z.object({
        label: z.string(),
        tokens_in: z.number().int().min(0),
        tokens_out: z.number().int().min(0),
        cost_usd: z.number().nullable(),
        ms: z.number().int().min(0),
      }),
    )
    .optional(),
  /** Findings the grounding gate dropped, with the reason. */
  grounding_dropped: z
    .array(
      z.object({
        title: z.string(),
        file: z.string(),
        start_line: z.number().int(),
        end_line: z.number().int(),
        reason: z.string(),
      }),
    )
    .optional(),
  /** Findings not stored because they match a learned dismissal (memory entry id). */
  suppressed: z
    .array(
      z.object({
        title: z.string(),
        /** Severity of the suppressed finding; absent in traces stored before it was recorded. */
        severity: Severity.optional(),
        file: z.string(),
        start_line: z.number().int(),
        memory_id: z.string(),
      }),
    )
    .optional(),
});
export type RunTrace = z.infer<typeof RunTrace>;

/**
 * One row of a PR's run history (every agent_runs row, any status). Surfaced on
 * the PR page so runs — including FAILED ones with their error — survive reload.
 */
export const RunSummary = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: z.string().nullable(), // running | done | failed | cancelled
  error: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  // USD cost of this run; null when unknown (failed/cancelled/legacy/no price).
  cost_usd: z.number().nullable(),
  findings_count: z.number().int().nullable(),
  grounding: z.string().nullable(),
  ran_at: z.string().nullable(),
  // Review outcome, denormalized onto the run row at completion (the timeline
  // has no FK to the review). score = the review's 0-100 score; blockers =
  // findings that trip the agent's gate. Null on failed/cancelled runs.
  score: z.number().int().nullable(),
  blockers: z.number().int().nullable(),
  /** Multi-agent run this run belongs to; null for single runs and the legacy `all` form. */
  multi_run_id: z.string().nullable(),
});
export type RunSummary = z.infer<typeof RunSummary>;
