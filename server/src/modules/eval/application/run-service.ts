import type {
  EvalCaseDraft,
  EvalCaseResult,
  EvalCaseRun,
  EvalConfigSnapshot,
  EvalFindingCaseDraft,
  EvalMetrics,
  EvalRunSummary,
  LLMProvider,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { CASE_RUNS_IN_FLIGHT_PER_AGENT, RUN_CONCURRENCY, RUN_COST_CAP_USD, RUN_TIMEOUT_MS } from '../constants.js';
import { datasetVersion, inputFingerprint } from '../domain/dataset.js';
import { erroredCase } from '../domain/matching.js';
import { computeMetrics, runCost, runStatus } from '../domain/metrics.js';
import { defaultSkillAgent, skillRunConfig, toOwner } from '../domain/owner.js';
import type { CaseCounts, ErrorReason } from '../domain/types.js';
import type {
  EvalAgentConfig,
  EvalCallContext,
  EvalOwner,
  EvalOwnerRef,
  EvalRunServiceDeps,
  RunCaseRef,
  SnapshotCase,
} from '../ports.js';
import { runCase, type RunCaseOutcome } from './executor.js';

/** The config a run executes and the skill it belongs to (null for an agent's own run). */
interface Resolved {
  config: EvalAgentConfig;
  skillId: string | null;
}

/**
 * Starts eval runs: `suite` runs of an owner's whole case set in the background over an in-memory snapshot, and
 * synchronous single-case runs of a saved case (stored as a `case` run) or of a draft (stored nowhere, A15).
 */
export class EvalRunService {
  /** Single-case runs in flight per executing agent (A18; one API process, as for reviews). */
  private readonly caseRunsInFlight = new Map<string, number>();

  constructor(private readonly deps: EvalRunServiceDeps) {}

  /** Run all evals of an agent (EP-AC8). */
  async start(workspaceId: string, agentId: string, ctx: EvalCallContext): Promise<EvalRunSummary> {
    return this.startSuite(workspaceId, { kind: 'agent', id: agentId }, undefined, ctx);
  }

  /** Run all evals of a skill with the chosen (or default) agent (EP-AC42). */
  async startSkill(
    workspaceId: string,
    skillId: string,
    agentId: string | undefined,
    ctx: EvalCallContext,
  ): Promise<EvalRunSummary> {
    return this.startSuite(workspaceId, { kind: 'skill', id: skillId }, agentId, ctx);
  }

  /** Run one saved case; the result is stored as a `case` run (EP-AC35). */
  async runSavedCase(
    workspaceId: string,
    ownerRef: EvalOwnerRef,
    caseId: string,
    agentId: string | undefined,
    ctx: EvalCallContext,
  ): Promise<EvalCaseRun> {
    const owner = toOwner(ownerRef);
    const resolved = await this.resolve(workspaceId, owner, agentId);
    const found = await this.deps.cases.get(workspaceId, owner, caseId);
    if (!found) throw new NotFoundError('Eval case not found');
    // Deep copy: an edit of the case while it runs must not reach this run (EP-AC9).
    const snapshot: SnapshotCase = structuredClone({
      id: found.id,
      name: found.name,
      expectation: found.expectation,
      input: found.input,
    });
    return this.executeSingle(workspaceId, resolved, snapshot, true, ctx);
  }

  /** Run an unsaved case typed in the case editor; nothing is stored (A15). */
  async runDraft(workspaceId: string, ownerRef: EvalOwnerRef, draft: EvalCaseDraft, ctx: EvalCallContext): Promise<EvalCaseRun> {
    const owner = toOwner(ownerRef);
    const drafts = this.requireDrafts();
    const snapshot = await drafts.manualDraft(workspaceId, owner, draft);
    const resolved = await this.resolve(workspaceId, owner, draft.agent_id);
    return this.executeSingle(workspaceId, resolved, snapshot, false, ctx);
  }

  /** Run the "Turn into eval case" preview's draft against the producing agent; nothing is stored (EP-AC34). */
  async runFindingDraft(
    workspaceId: string,
    findingId: string,
    draft: EvalFindingCaseDraft,
    ctx: EvalCallContext,
  ): Promise<EvalCaseRun> {
    const { agentId, snapshot } = await this.requireDrafts().findingDraft(workspaceId, findingId, draft);
    const resolved = await this.resolve(workspaceId, { kind: 'agent', id: agentId }, undefined);
    return this.executeSingle(workspaceId, resolved, snapshot, false, ctx);
  }

  private requireDrafts() {
    if (!this.deps.drafts) throw new NotFoundError('Draft runs are not available');
    return this.deps.drafts;
  }

  /**
   * The executing config: the agent's own, or for a skill the chosen agent (default: the agent of the skill's
   * latest run, else the first enabled agent) with only the skill under test attached (A16).
   */
  private async resolve(workspaceId: string, owner: EvalOwner, agentChoice: string | undefined): Promise<Resolved> {
    const { deps } = this;
    if (owner.kind === 'agent') {
      const config = await deps.agents.getConfig(workspaceId, owner.id);
      if (!config) throw new NotFoundError('Agent not found');
      return { config, skillId: null };
    }
    const skill = await deps.skills?.get(workspaceId, owner.id);
    if (!skill) throw new NotFoundError('Skill not found');
    let agentId = agentChoice ?? null;
    if (!agentId) {
      const [latest] = await deps.runs.list(workspaceId, owner, 1);
      agentId = defaultSkillAgent(latest?.agent_id ?? null, await deps.agents.list(workspaceId));
    }
    const agent = agentId ? await deps.agents.getConfig(workspaceId, agentId) : null;
    if (!agent) {
      if (agentChoice) throw new NotFoundError('Agent not found');
      throw new AppError('no_agent', 'Create or enable an agent to run this skill’s eval cases.', 422);
    }
    const config = skillRunConfig(agent, {
      id: skill.id,
      name: skill.name,
      version: skill.version,
      type: skill.type,
      body: skill.body,
    });
    return { config, skillId: skill.id };
  }

  private async startSuite(
    workspaceId: string,
    owner: EvalOwner,
    agentChoice: string | undefined,
    ctx: EvalCallContext,
  ): Promise<EvalRunSummary> {
    const { deps } = this;
    const resolved = await this.resolve(workspaceId, owner, agentChoice);
    // Deep copies: later edits to the agent, the skill or the cases must never reach this run (EP-AC9).
    const config = structuredClone(resolved.config);

    const snapshot = structuredClone(await deps.cases.snapshot(workspaceId, owner));
    if (snapshot.length === 0) throw new AppError('no_cases', 'There are no eval cases to run', 422);

    // A run orphaned by a restart (or overdue) must not block a new one (EP-AC26). One running run per executing agent (A20).
    await deps.reconcileStale?.(workspaceId, config.id);
    if (await deps.runs.hasRunning(workspaceId, config.id)) {
      throw new AppError('run_in_progress', 'An eval run is already in progress for this agent', 409);
    }

    // ConfigError (no API key) propagates as 500; nothing is created yet.
    const llm = await deps.getLlm(config.provider);

    const refs: RunCaseRef[] = snapshot.map((c) => ({
      id: c.id,
      name: c.name,
      expectation: c.expectation,
      fingerprint: inputFingerprint(c.input),
    }));
    const dataset = datasetVersion(refs);
    const startedAt = deps.now();
    const summary = await deps.runs.insertRunning({
      workspaceId,
      agentId: config.id,
      agentName: config.name,
      skillId: resolved.skillId,
      startedAt,
      config: toConfigSnapshot(config),
      datasetVersion: dataset.version,
      cases: refs,
    });
    if (!summary) throw new AppError('run_in_progress', 'An eval run is already in progress for this agent', 409);

    deps.background(() => this.execute(summary, config, snapshot, llm, startedAt, ctx));
    return summary;
  }

  /** One case through the same executor as a suite; at most CASE_RUNS_IN_FLIGHT_PER_AGENT at once per agent. */
  private async executeSingle(
    workspaceId: string,
    resolved: Resolved,
    snapshot: SnapshotCase,
    store: boolean,
    ctx: EvalCallContext,
  ): Promise<EvalCaseRun> {
    const { deps } = this;
    const config = structuredClone(resolved.config);
    const key = `${workspaceId}:${config.id}`;
    const inFlight = this.caseRunsInFlight.get(key) ?? 0;
    if (inFlight >= CASE_RUNS_IN_FLIGHT_PER_AGENT) {
      throw new AppError('case_run_busy', 'Too many single-case runs of this agent are in flight; try again shortly.', 429);
    }
    this.caseRunsInFlight.set(key, inFlight + 1);
    try {
      // ConfigError (no API key) propagates as 500 before any model call.
      const llm = await deps.getLlm(config.provider);
      const startedAt = deps.now();
      const out = await runCase(
        snapshot,
        config,
        llm,
        {
          parseDiff: deps.parseDiff,
          verbose: deps.verbose,
          ...(deps.caseTimeoutMs !== undefined ? { timeoutMs: deps.caseTimeoutMs } : {}),
        },
        {
          runId: store ? `case:${snapshot.id}` : 'draft',
          correlationId: ctx.correlationId,
          ...(ctx.logger ? { logger: ctx.logger } : {}),
        },
      );
      const finishedAt = deps.now();
      const configSnapshot = toConfigSnapshot(config);
      let runId: string | null = null;
      if (store) {
        const refs: RunCaseRef[] = [
          { id: snapshot.id, name: snapshot.name, expectation: snapshot.expectation, fingerprint: inputFingerprint(snapshot.input) },
        ];
        const status = runStatus([out.counts]);
        const stored = await deps.runs.insertCaseRun({
          workspaceId,
          agentId: config.id,
          agentName: config.name,
          skillId: resolved.skillId,
          startedAt,
          config: configSnapshot,
          datasetVersion: datasetVersion(refs).version,
          cases: refs,
          result: out.result,
          finish: {
            status,
            error: status === 'failed' ? (out.result.error ?? 'case errored') : null,
            finishedAt,
            metrics: status === 'failed' ? null : computeMetrics([out.counts]),
            costUsd: runCost([out.result]),
            tokensIn: out.result.tokens_in,
            tokensOut: out.result.tokens_out,
            durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
          },
        });
        runId = stored.id;
      }
      // Counts and ids only: never prompt, diff, PR or finding text.
      ctx.logger?.info(
        {
          event: 'eval.case_run',
          runId,
          stored: store,
          agentId: config.id,
          agentVersion: config.version,
          skillId: resolved.skillId,
          status: out.result.status,
          error: out.result.error,
          matches: out.result.findings.filter((f) => f.matches).length,
          findings: out.counts.kept,
          invalidCitations: out.counts.dropped,
          tokensIn: out.result.tokens_in,
          tokensOut: out.result.tokens_out,
          costUsd: out.result.cost_usd,
          durationMs: out.result.duration_ms,
        },
        'eval case run finished',
      );
      return {
        run_id: runId,
        case_id: store ? snapshot.id : null,
        agent_id: config.id,
        agent_name: config.name,
        agent_version: config.version,
        provider: config.provider,
        model: config.model,
        started_at: startedAt.toISOString(),
        finished_at: finishedAt.toISOString(),
        result: out.result,
      };
    } finally {
      const left = (this.caseRunsInFlight.get(key) ?? 1) - 1;
      if (left <= 0) this.caseRunsInFlight.delete(key);
      else this.caseRunsInFlight.set(key, left);
    }
  }

  private async execute(
    summary: EvalRunSummary,
    config: EvalAgentConfig,
    snapshot: SnapshotCase[],
    llm: LLMProvider,
    startedAt: Date,
    ctx: EvalCallContext,
  ): Promise<void> {
    const { deps } = this;
    const results: EvalCaseResult[] = [];
    const counts: CaseCounts[] = [];
    try {
      const queue = [...snapshot];
      const deadline = startedAt.getTime() + RUN_TIMEOUT_MS;
      let knownCost = 0; // only known case costs count; an unknown cost adds nothing (EP-AC25)
      const worker = async (): Promise<void> => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          // Checked before a worker takes a case: unstarted cases are errored, never started.
          const stop: ErrorReason | null =
            knownCost >= RUN_COST_CAP_USD ? 'budget_exceeded' : deps.now().getTime() >= deadline ? 'run_timeout' : null;
          const out: RunCaseOutcome = stop
            ? unstarted(next, stop)
            : await runCase(
                next,
                config,
                llm,
                {
                  parseDiff: deps.parseDiff,
                  verbose: deps.verbose,
                  ...(deps.caseTimeoutMs !== undefined ? { timeoutMs: deps.caseTimeoutMs } : {}),
                },
                { runId: summary.id, correlationId: ctx.correlationId, ...(ctx.logger ? { logger: ctx.logger } : {}) },
              );
          knownCost += out.result.cost_usd ?? 0;
          results.push(out.result);
          counts.push(out.counts);
          await deps.runs.appendResult(summary.id, out.result);
        }
      };
      await Promise.all(Array.from({ length: Math.min(RUN_CONCURRENCY, snapshot.length) }, worker));

      const status = runStatus(counts);
      const metrics: EvalMetrics | null = status === 'failed' ? null : computeMetrics(counts);
      await this.finishRun(summary, config, startedAt, ctx, results, metrics, status, status === 'failed' ? 'every case errored' : null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unexpected error';
      await this.finishRun(summary, config, startedAt, ctx, results, null, 'failed', message);
    }
  }

  private async finishRun(
    summary: EvalRunSummary,
    config: EvalAgentConfig,
    startedAt: Date,
    ctx: EvalCallContext,
    results: EvalCaseResult[],
    metrics: EvalMetrics | null,
    status: 'completed' | 'failed',
    error: string | null,
  ): Promise<void> {
    const { deps } = this;
    const finishedAt = deps.now();
    const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());
    const costUsd = runCost(results);
    const tokensIn = results.reduce((n, r) => n + r.tokens_in, 0);
    const tokensOut = results.reduce((n, r) => n + r.tokens_out, 0);
    await deps.runs.finish(summary.id, { status, error, finishedAt, metrics, costUsd, tokensIn, tokensOut, durationMs });
    // Counts and ids only: never prompt, diff, PR or finding text.
    ctx.logger?.info(
      {
        event: 'eval.run',
        runId: summary.id,
        agentId: summary.agent_id,
        agentVersion: config.version,
        dataset: summary.dataset.short,
        cases: summary.dataset.cases,
        scored: metrics?.scored ?? 0,
        errored: results.filter((r) => r.status === 'errored').length,
        recall: metrics?.recall ?? null,
        precision: metrics?.precision ?? null,
        citationPassRate: metrics?.citation_pass_rate ?? null,
        invalidCitations: metrics?.invalid_citations ?? 0,
        tokensIn,
        tokensOut,
        costUsd,
        durationMs,
        status,
      },
      'eval run finished',
    );
  }
}

/** The stored config of a run (skills without bodies). */
function toConfigSnapshot(config: EvalAgentConfig): EvalConfigSnapshot {
  return {
    agent_version: config.version,
    provider: config.provider,
    model: config.model,
    system_prompt: config.systemPrompt,
    strategy: config.strategy,
    skills: config.skills.map((s) => ({ id: s.id, name: s.name, version: s.version })),
  };
}

/** A case that never started because a run limit was hit. */
function unstarted(c: SnapshotCase, reason: ErrorReason): RunCaseOutcome {
  return {
    result: { ...erroredCase(c, reason, 0), findings: [] },
    counts: { type: c.expectation.type, status: 'errored', matched: 0, kept: 0, dropped: 0 },
  };
}
