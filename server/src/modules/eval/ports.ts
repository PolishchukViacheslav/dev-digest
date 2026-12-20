// server/src/modules/eval/ports.ts — ports ring. Imports @devdigest/shared types only (never ./domain/*).
import type {
  EvalCase, EvalCaseInputDraft, EvalCaseResult, EvalCaseSource, EvalCaseSummary, EvalConfigSnapshot,
  EvalExpectation, EvalFindingCaseDraft, EvalFrozenInput, EvalMetrics, EvalRunSummary, FindingCategory,
  LLMProvider, Provider, ReviewStrategy, Severity, UnifiedDiff,
} from '@devdigest/shared';

/** Owner of a case set and of its runs: an agent, or a skill (executed by a chosen agent). */
export type EvalOwner = { kind: 'agent'; id: string } | { kind: 'skill'; id: string };
/** An owner, or a bare agent id (the agent-owned set; kept for the agent routes and their callers). */
export type EvalOwnerRef = EvalOwner | string;
/** A skill as a skill run snapshots it. */
export interface EvalSkill { id: string; name: string; version: number; type: string; body: string; enabled: boolean }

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
/** Values for inserting a case (workspace-scoped). Exactly one of agentId / skillId is set. */
export interface NewEvalCase {
  workspaceId: string; agentId: string | null; skillId?: string | null; name: string; expectation: EvalExpectation;
  input: EvalFrozenInput; notes: string | null; source: EvalCaseSource | null; sourceFindingId: string | null; now: Date;
}
/** Fields a PATCH may change (`input` only for manual and curated cases; the service enforces it). */
export interface EvalCasePatchValues { name?: string; expectation?: EvalExpectation; notes?: string | null; input?: EvalFrozenInput }
/** Persistence port for eval cases; every method is workspace-scoped and owner-scoped. */
export interface EvalCaseStore {
  countByOwner(workspaceId: string, owner: EvalOwnerRef): Promise<number>;
  findIdBySource(workspaceId: string, agentId: string, findingId: string): Promise<string | null>;
  /**
   * `{ conflictCaseId }` when (agent_id, source_finding_id) already exists; `{ limitReached: true }` when the owner
   * already has `maxCases` cases. The count and the insert are atomic per owner (concurrent creates cannot overshoot).
   */
  insert(values: NewEvalCase, maxCases?: number): Promise<EvalCase | { conflictCaseId: string } | { limitReached: true }>;
  /** created_at ascending; last_result is null here (the service fills it). */
  list(workspaceId: string, owner: EvalOwnerRef): Promise<EvalCaseSummary[]>;
  get(workspaceId: string, owner: EvalOwnerRef, caseId: string): Promise<EvalCase | null>;
  update(workspaceId: string, owner: EvalOwnerRef, caseId: string, patch: EvalCasePatchValues, now: Date): Promise<EvalCase | null>;
  remove(workspaceId: string, owner: EvalOwnerRef, caseId: string): Promise<boolean>;
  /** Every case of the owner with its frozen input, sorted by id. */
  snapshot(workspaceId: string, owner: EvalOwnerRef): Promise<SnapshotCase[]>;
}
/** Values for inserting a run. `agentId` is the executing agent; `skillId` is set when the run belongs to a skill. */
export interface NewEvalRun {
  workspaceId: string; agentId: string; agentName: string; skillId?: string | null; startedAt: Date;
  config: EvalConfigSnapshot; datasetVersion: string; cases: RunCaseRef[];
}
/** A finished single-case run (kind `case`), written in one statement. */
export interface NewEvalCaseRun extends NewEvalRun { result: EvalCaseResult; finish: EvalRunFinish }
/** One case's result from a stored single-case run. */
export interface StoredCaseRunResult { runId: string; finishedAt: string; result: EvalCaseResult }
/** Final values written when a run ends. */
export interface EvalRunFinish {
  status: 'completed' | 'failed'; error: string | null; finishedAt: Date; metrics: EvalMetrics | null;
  costUsd: number | null; tokensIn: number; tokensOut: number; durationMs: number;
}
/** A run as stored: summary, config, case refs and per-case results. `kind` undefined = 'suite'. */
export interface StoredEvalRun {
  summary: EvalRunSummary; config: EvalConfigSnapshot; cases: RunCaseRef[]; results: EvalCaseResult[];
  kind?: 'suite' | 'case';
}
/**
 * Persistence port for eval runs; every method is workspace-scoped. Owner reads (list, latestFinished, recent)
 * see only `suite` runs of that owner: an agent's own runs exclude skill runs (EP-AC43).
 */
export interface EvalRunStore {
  /** A `suite` run. null when the executing agent already has a `running` run (partial unique index). */
  insertRunning(values: NewEvalRun): Promise<EvalRunSummary | null>;
  /** A finished `case` run (one saved case); never listed by `list`, `latestFinished` or `recent`. */
  insertCaseRun(values: NewEvalCaseRun): Promise<EvalRunSummary>;
  /** Any `running` run executed by this agent, whatever its owner (A20). */
  hasRunning(workspaceId: string, agentId: string): Promise<boolean>;
  /** One statement: append the result and progress.done + 1 (safe for 3 concurrent writers). */
  appendResult(runId: string, result: EvalCaseResult): Promise<void>;
  /** Writes the final values only while the run is still `running` (a late writer cannot overwrite a reaped run). */
  finish(runId: string, values: EvalRunFinish): Promise<void>;
  /**
   * Finishes every `running` run that started at or before `olderThan`: for an agent, every run it executes (any
   * owner); for a skill, the skill's runs. Snapshot cases without a result become `run_timeout`; metrics are computed
   * from the results.
   */
  finishStale(workspaceId: string, owner: EvalOwnerRef, olderThan: Date): Promise<void>;
  /** The owner's `suite` runs, newest first. */
  list(workspaceId: string, owner: EvalOwnerRef, limit: number): Promise<EvalRunSummary[]>;
  /** A run of the owner, `suite` or `case`. */
  get(workspaceId: string, owner: EvalOwnerRef, runId: string): Promise<StoredEvalRun | null>;
  /** The owner's newest finished `suite` run. */
  latestFinished(workspaceId: string, owner: EvalOwnerRef): Promise<StoredEvalRun | null>;
  /** The owner's `case` runs, newest first. */
  latestCaseRuns(workspaceId: string, owner: EvalOwnerRef, limit: number): Promise<StoredCaseRunResult[]>;
  /** Agent-owned `suite` runs of every agent, newest first. */
  recent(workspaceId: string, limit: number): Promise<EvalRunSummary[]>;
}
/** Read access to agents owned by the agents module (structural wrapper in infrastructure). */
export interface EvalAgentSource {
  get(workspaceId: string, agentId: string): Promise<EvalAgentSummary | null>;
  getConfig(workspaceId: string, agentId: string): Promise<EvalAgentConfig | null>;
  list(workspaceId: string): Promise<EvalAgentSummary[]>;
}
/** Read access to skills owned by the skills module (structural wrapper in infrastructure). */
export interface EvalSkillSource { get(workspaceId: string, skillId: string): Promise<EvalSkill | null> }
/** A case that is run without being stored (Run case on unsaved changes, A15). */
export interface EvalDraftInput { name: string; expectation: EvalExpectation; input: EvalCaseInputDraft }
/** Builds validated drafts (implemented by EvalCaseService). Nothing is stored. */
export interface EvalDraftSource {
  /** A manual draft, normalised and validated against its own input (422 invalid_input / invalid_expectation). */
  manualDraft(workspaceId: string, owner: EvalOwner, draft: EvalDraftInput): Promise<SnapshotCase>;
  /** The preview draft of a triaged finding with the edited name and expectation; agentId = producing agent. */
  findingDraft(workspaceId: string, findingId: string, draft: EvalFindingCaseDraft): Promise<{ agentId: string; snapshot: SnapshotCase }>;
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
  cases: EvalCaseStore; runs: Pick<EvalRunStore, 'latestFinished' | 'latestCaseRuns'>; agents: EvalAgentSource;
  findings: EvalFindingSource; diffs: EvalDiffSource; now: () => Date;
  /** Skill-owned case sets; without it every skill owner answers 404. Wiring always supplies it. */
  skills?: EvalSkillSource;
}
/** Dependencies of EvalReportService. */
export interface EvalReportServiceDeps {
  cases: Pick<EvalCaseStore, 'countByOwner'>; runs: EvalRunStore; agents: EvalAgentSource;
  /** Finishes the owner's runs orphaned or overdue (EP-AC26); called before every read. Wiring always supplies it. */
  reconcileStale?: ReconcileStale;
  /** Skill-owned runs; without it every skill owner answers 404. Wiring always supplies it. */
  skills?: EvalSkillSource;
}
/** Finishes the owner's `running` runs older than RUN_TIMEOUT_MS. */
export type ReconcileStale = (workspaceId: string, owner: EvalOwnerRef) => Promise<void>;
/** Dependencies of EvalRunService. */
export interface EvalRunServiceDeps {
  cases: Pick<EvalCaseStore, 'snapshot' | 'get'>; runs: EvalRunStore; agents: EvalAgentSource;
  /** Skill runs (A16); without it every skill owner answers 404. Wiring always supplies it. */
  skills?: EvalSkillSource;
  /** Draft validation for Run case on unsaved changes; without it draft runs answer 404. Wiring always supplies it. */
  drafts?: EvalDraftSource;
  /** Throws ConfigError when the provider has no key. */
  getLlm: (provider: Provider) => Promise<LLMProvider>;
  parseDiff: (raw: string) => UnifiedDiff;
  now: () => Date;
  /** Wiring: fire-and-forget with a logged catch. Tests: collect and await. */
  background: (task: () => Promise<void>) => void;
  verbose: boolean;                                    // AppConfig.promptLogVerbose
  /** Called before the running-run check, so a run orphaned by a restart never blocks a new one (EP-AC26). */
  reconcileStale?: ReconcileStale;
  /** Test seam; defaults to CASE_TIMEOUT_MS. */
  caseTimeoutMs?: number;
}
