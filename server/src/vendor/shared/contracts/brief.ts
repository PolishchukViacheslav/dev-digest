import { z } from 'zod';
import { Provider } from './knowledge.js';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Blast radius HTTP response (GET /pulls/:id/blast) ----
// Extends BlastRadius, so every response also parses as BlastRadius. The
// repo-intel facade (server-internal BlastResult) is mapped into this shape by
// the blast module; numbers and summary are computed, never generated.
export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const RankedBlastCaller = BlastCaller.extend({
  rank: z.number(),
  /** Endpoints / crons reached from this caller's file (within BFS_DEPTH hops) — the graph's edges. */
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
});
export type RankedBlastCaller = z.infer<typeof RankedBlastCaller>;

export const BlastDownstreamEntry = DownstreamImpact.extend({
  /** File that declares the changed symbol. */
  file: z.string(),
  /** Highest caller rank — the sort key, most important first. */
  rank: z.number(),
  callers: z.array(RankedBlastCaller),
});
export type BlastDownstreamEntry = z.infer<typeof BlastDownstreamEntry>;

export const BlastCounts = z.object({
  symbols: z.number().int(),
  callers: z.number().int(),
  endpoints: z.number().int(),
  crons: z.number().int(),
});
export type BlastCounts = z.infer<typeof BlastCounts>;

export const BlastRadiusResponse = BlastRadius.extend({
  downstream: z.array(BlastDownstreamEntry),
  counts: BlastCounts,
  /** True when the index is missing, failed or partial; `reason` says which. */
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
  /** Commit the index was built at: caller line numbers refer to it (null without an index). */
  indexed_sha: z.string().nullable(),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Prior PRs touching the changed files (GET /pulls/:id/history) ----
// Extends PrHistory, so every response also parses as PrHistory. Built from the
// repo clone's first-parent history (merge / squash subjects), no model.
export const PriorPr = PrHistoryItem.extend({
  /** Commit that merged the PR into the default branch. */
  sha: z.string(),
  /** PR page on GitHub, or null when the repo it was opened in is unknown. */
  url: z.string().nullable(),
});
export type PriorPr = z.infer<typeof PriorPr>;

export const PriorPrsResponse = PrHistory.extend({
  history: z.array(PriorPr),
  /** True when the repo clone is missing, so no history could be read. */
  degraded: z.boolean(),
});
export type PriorPrsResponse = z.infer<typeof PriorPrsResponse>;

// ---- Smart Diff ----
/** File role in the reviewer-ordered diff; members are listed in display order. */
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json) ----
/** A place in the diff the reviewer should look at first: a new-side line plus why. */
export const ReviewFocusItem = z.object({
  file: z.string().min(1),
  line: z.number().int().min(1),
  reason: z.string().min(1).max(200),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

export const PrBrief = z.object({
  summary: z.string().min(1).max(600),
  intent: Intent.nullable(),
  blast: BlastRadius.nullable(),
  risks: Risks,
  history: PrHistory,
  review_focus: z.array(ReviewFocusItem),
});
export type PrBrief = z.infer<typeof PrBrief>;

// ---- Stored PR Brief (GET /pulls/:id/brief) ----
/** What fed the generation. */
export const BriefInputKind = z.enum([
  'intent',
  'blast',
  'diff_stats',
  'pr_description',
  'linked_issue',
  'specs',
]);
export type BriefInputKind = z.infer<typeof BriefInputKind>;

export const BriefInputStatus = z.enum(['used', 'truncated', 'stale', 'degraded', 'missing']);
export type BriefInputStatus = z.infer<typeof BriefInputStatus>;

export const BriefInput = z.object({
  kind: BriefInputKind,
  status: BriefInputStatus,
  /** Short human-readable note (what was trimmed, why it is missing); null when nothing to add. */
  detail: z.string().nullable(),
});
export type BriefInput = z.infer<typeof BriefInput>;

/** A generated brief plus the facts needed to judge it: commit, time, model, inputs. */
export const PrBriefRecord = PrBrief.extend({
  head_sha: z.string(),
  /** ISO timestamp. */
  generated_at: z.string(),
  provider: Provider,
  model: z.string(),
  inputs: z.array(BriefInput),
});
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;

export const PrBriefState = z.object({
  pr_id: z.string(),
  current_head_sha: z.string(),
  /** record != null && record.head_sha !== current_head_sha */
  stale: z.boolean(),
  /** null → never generated (empty state). */
  record: PrBriefRecord.nullable(),
});
export type PrBriefState = z.infer<typeof PrBriefState>;
