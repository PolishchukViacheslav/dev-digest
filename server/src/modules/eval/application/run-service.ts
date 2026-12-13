import type { EvalCaseResult, EvalConfigSnapshot, EvalMetrics, EvalRunSummary, LLMProvider } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { RUN_CONCURRENCY } from '../constants.js';
import { datasetVersion, inputFingerprint } from '../domain/dataset.js';
import { computeMetrics, runCost, runStatus } from '../domain/metrics.js';
import type { CaseCounts } from '../domain/types.js';
import type {
  EvalAgentConfig,
  EvalCallContext,
  EvalRunServiceDeps,
  RunCaseRef,
  SnapshotCase,
} from '../ports.js';
import { runCase } from './executor.js';

/** Starts eval runs and executes them in the background over an in-memory snapshot. */
export class EvalRunService {
  constructor(private readonly deps: EvalRunServiceDeps) {}

  async start(workspaceId: string, agentId: string, ctx: EvalCallContext): Promise<EvalRunSummary> {
    const { deps } = this;
    const live = await deps.agents.getConfig(workspaceId, agentId);
    if (!live) throw new NotFoundError('Agent not found');
    // Deep copies: later edits to the agent or its cases must never reach this run (EP-AC9).
    const config = structuredClone(live);

    const snapshot = structuredClone(await deps.cases.snapshot(workspaceId, agentId));
    if (snapshot.length === 0) throw new AppError('no_cases', 'The agent has no eval cases', 422);

    if (await deps.runs.hasRunning(workspaceId, agentId)) {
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
    const configSnapshot: EvalConfigSnapshot = {
      agent_version: config.version,
      provider: config.provider,
      model: config.model,
      system_prompt: config.systemPrompt,
      strategy: config.strategy,
      skills: config.skills.map((s) => ({ id: s.id, name: s.name, version: s.version })),
    };
    const startedAt = deps.now();
    const summary = await deps.runs.insertRunning({
      workspaceId,
      agentId,
      agentName: config.name,
      startedAt,
      config: configSnapshot,
      datasetVersion: dataset.version,
      cases: refs,
    });
    if (!summary) throw new AppError('run_in_progress', 'An eval run is already in progress for this agent', 409);

    deps.background(() => this.execute(summary, config, snapshot, llm, startedAt, ctx));
    return summary;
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
      const worker = async (): Promise<void> => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const out = await runCase(
            next,
            config,
            llm,
            { parseDiff: deps.parseDiff, verbose: deps.verbose },
            { runId: summary.id, correlationId: ctx.correlationId, ...(ctx.logger ? { logger: ctx.logger } : {}) },
          );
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
