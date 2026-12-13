// server/src/modules/eval/ports.ts — ports ring. Imports @devdigest/shared types only (never ./domain/*).
import type {
  EvalCase, EvalCaseResult, EvalCaseSource, EvalCaseSummary, EvalConfigSnapshot, EvalExpectation,
  EvalFrozenInput, EvalMetrics, EvalRunSummary, FindingCategory, LLMProvider, Provider, ReviewStrategy,
  Severity, UnifiedDiff,
} from '@devdigest/shared';

/** A triaged finding with its PR and repo, as the case service needs it. */
export interface EvalFinding {
  id: string; file: string; startLine: number; endLine: number;
  severity: Severity; category: FindingCategory; title: string;
  decision: 'accepted' | 'dismissed' | null;          // accepted_at / dismissed_at (mutually exclusive)
  reviewId: string; agentId: string | null;            // reviews.agent_id
  pr: { id: string; number: number; title: string; body: string | null; base: string; headSha: string };
  repo: { id: string; owner: string; name: string };
}
/** Agent identity for lists and dashboard rows. */
export interface EvalAgentSummary { id: string; name: string; model: string; enabled: boolean }
/** Agent configuration as a run snapshots it. */
export interface EvalAgentConfig extends EvalAgentSummary {
  version: number; provider: Provider; systemPrompt: string; strategy: ReviewStrategy;
  /** Enabled skills only, agent order. Bodies stay in memory; never stored on a run. */
  skills: { id: string; name: string; version: number; type: string; body: string }[];
}
/** A case as frozen into a run (in memory). */
export interface SnapshotCase { id: string; name: string; expectation: EvalExpectation; input: EvalFrozenInput }
/** The persisted part of a run's case snapshot. */
export interface RunCaseRef { id: string; name: string; expectation: EvalExpectation; fingerprint: string }
/** Values for inserting a case (workspace-scoped). */
export interface NewEvalCase {
  workspaceId: string; agentId: string; name: string; expectation: EvalExpectation; input: EvalFrozenInput;
  notes: string | null; source: EvalCaseSource | null; sourceFindingId: string | null; now: Date;
}
/** Fields a PATCH may change. */
export interface EvalCasePatchValues { name?: string; expectation?: EvalExpectation; notes?: string | null }
/** Persistence port for eval cases; every method is workspace-scoped. */
export interface EvalCaseStore {
  countByAgent(workspaceId: string, agentId: string): Promise<number>;
  findIdBySource(workspaceId: string, agentId: string, findingId: string): Promise<string | null>;
  /** `{ conflictCaseId }` when (agent_id, source_finding_id) already exists. */
  insert(values: NewEvalCase): Promise<EvalCase | { conflictCaseId: string }>;
  /** created_at ascending; last_result is null here (the service fills it). */
  list(workspaceId: string, agentId: string): Promise<EvalCaseSummary[]>;
  get(workspaceId: string, agentId: string, caseId: string): Promise<EvalCase | null>;
  update(workspaceId: string, agentId: string, caseId: string, patch: EvalCasePatchValues, now: Date): Promise<EvalCase | null>;
  remove(workspaceId: string, agentId: string, caseId: string): Promise<boolean>;
  /** Every case of the agent with its frozen input, sorted by id. */
  snapshot(workspaceId: string, agentId: string): Promise<SnapshotCase[]>;
}
/** Values for inserting a `running` run. */
export interface NewEvalRun {
  workspaceId: string; agentId: string; agentName: string; startedAt: Date;
  config: EvalConfigSnapshot; datasetVersion: string; cases: RunCaseRef[];
}
/** Final values written when a run ends. */
export interface EvalRunFinish {
  status: 'completed' | 'failed'; error: string | null; finishedAt: Date; metrics: EvalMetrics | null;
  costUsd: number | null; tokensIn: number; tokensOut: number; durationMs: number;
}
/** A run as stored: summary, config, case refs and per-case results. */
export interface StoredEvalRun { summary: EvalRunSummary; config: EvalConfigSnapshot; cases: RunCaseRef[]; results: EvalCaseResult[] }
/** Persistence port for eval runs; every method is workspace-scoped. */
export interface EvalRunStore {
  /** null when the agent already has a `running` run (partial unique index). */
  insertRunning(values: NewEvalRun): Promise<EvalRunSummary | null>;
  hasRunning(workspaceId: string, agentId: string): Promise<boolean>;
  /** One statement: append the result and progress.done + 1 (safe for 3 concurrent writers). */
  appendResult(runId: string, result: EvalCaseResult): Promise<void>;
  finish(runId: string, values: EvalRunFinish): Promise<void>;
  /** Newest first. */
  list(workspaceId: string, agentId: string, limit: number): Promise<EvalRunSummary[]>;
  get(workspaceId: string, agentId: string, runId: string): Promise<StoredEvalRun | null>;
  latestFinished(workspaceId: string, agentId: string): Promise<StoredEvalRun | null>;
  /** All agents, newest first. */
  recent(workspaceId: string, limit: number): Promise<EvalRunSummary[]>;
}
/** Read access to agents owned by the agents module (structural wrapper in infrastructure). */
export interface EvalAgentSource {
  get(workspaceId: string, agentId: string): Promise<EvalAgentSummary | null>;
  getConfig(workspaceId: string, agentId: string): Promise<EvalAgentConfig | null>;
  list(workspaceId: string): Promise<EvalAgentSummary[]>;
}
/** Read access to a finding with its PR and repo. */
export interface EvalFindingSource { get(workspaceId: string, findingId: string): Promise<EvalFinding | null> }
/** Unified diff of the finding's file only (with diff --git/---/+++ headers), or null when DevDigest has none. */
export interface EvalDiffSource { fileDiff(finding: EvalFinding): Promise<string | null> }
/** Per-call context passed to service methods. */
export interface EvalCallContext {
  correlationId: string;
  logger?: { info(obj: Record<string, unknown>, msg: string): void; warn?(obj: Record<string, unknown>, msg: string): void };
}
/** Dependencies of EvalCaseService. */
export interface EvalCaseServiceDeps {
  cases: EvalCaseStore; runs: Pick<EvalRunStore, 'latestFinished'>; agents: EvalAgentSource;
  findings: EvalFindingSource; diffs: EvalDiffSource; now: () => Date;
}
/** Dependencies of EvalReportService. */
export interface EvalReportServiceDeps { cases: Pick<EvalCaseStore, 'countByAgent'>; runs: EvalRunStore; agents: EvalAgentSource }
/** Dependencies of EvalRunService. */
export interface EvalRunServiceDeps {
  cases: Pick<EvalCaseStore, 'snapshot'>; runs: EvalRunStore; agents: EvalAgentSource;
  /** Throws ConfigError when the provider has no key. */
  getLlm: (provider: Provider) => Promise<LLMProvider>;
  parseDiff: (raw: string) => UnifiedDiff;
  now: () => Date;
  /** Wiring: fire-and-forget with a logged catch. Tests: collect and await. */
  background: (task: () => Promise<void>) => void;
  verbose: boolean;                                    // AppConfig.promptLogVerbose
}
