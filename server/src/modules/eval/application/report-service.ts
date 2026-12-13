// Application ring: every read about runs. Makes no model calls.
import type {
  EvalDashboard,
  EvalRunComparison,
  EvalRunDetail,
  EvalRunList,
  EvalRunSummary,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { DASHBOARD_RECENT_RUNS, DASHBOARD_TREND_POINTS, RUN_HISTORY_LIMIT } from '../constants.js';
import { computeCallout } from '../domain/callout.js';
import { compareRuns } from '../domain/comparison.js';
import type { EvalReportServiceDeps, StoredEvalRun } from '../ports.js';

export class EvalReportService {
  constructor(private readonly deps: EvalReportServiceDeps) {}

  async listRuns(workspaceId: string, agentId: string): Promise<EvalRunList> {
    await this.requireAgent(workspaceId, agentId);
    await this.deps.reconcileStale?.(workspaceId, agentId);
    const runs = await this.deps.runs.list(workspaceId, agentId, RUN_HISTORY_LIMIT);
    // The rule needs per-case results, which summaries do not carry: load the two latest finished runs in full.
    const latestTwo = await Promise.all(
      runs
        .filter((r) => r.status !== 'running')
        .slice(0, 2)
        .map((r) => this.deps.runs.get(workspaceId, agentId, r.id)),
    );
    const callout = computeCallout(
      latestTwo.flatMap((s) =>
        s ? [{ status: s.summary.status, agent_version: s.summary.agent_version, metrics: s.summary.metrics, results: s.results }] : [],
      ),
    );
    return { runs, callout };
  }

  async getRun(workspaceId: string, agentId: string, runId: string): Promise<EvalRunDetail> {
    await this.requireAgent(workspaceId, agentId);
    await this.deps.reconcileStale?.(workspaceId, agentId);
    const stored = await this.deps.runs.get(workspaceId, agentId, runId);
    if (!stored) throw new NotFoundError('Eval run not found');
    return { ...stored.summary, config: stored.config, results: stored.results };
  }

  async compare(
    workspaceId: string,
    agentId: string,
    baseId: string,
    headId: string,
  ): Promise<EvalRunComparison> {
    await this.requireAgent(workspaceId, agentId);
    await this.deps.reconcileStale?.(workspaceId, agentId);
    if (baseId === headId) {
      throw new AppError('invalid_comparison', 'Pick two different runs to compare.', 422);
    }
    const [base, head] = await Promise.all([
      this.deps.runs.get(workspaceId, agentId, baseId),
      this.deps.runs.get(workspaceId, agentId, headId),
    ]);
    if (!base || !head) throw new NotFoundError('Eval run not found');
    if (base.summary.status === 'running' || head.summary.status === 'running') {
      throw new AppError('invalid_comparison', 'A run that is still running cannot be compared.', 422);
    }
    return { base: base.summary, head: head.summary, ...compareRuns(toCompareInput(base), toCompareInput(head)) };
  }

  async dashboard(workspaceId: string): Promise<EvalDashboard> {
    const agents = await this.deps.agents.list(workspaceId);
    const rows = await Promise.all(
      agents.map(async (a) => {
        await this.deps.reconcileStale?.(workspaceId, a.id);
        const [cases, runs] = await Promise.all([
          this.deps.cases.countByAgent(workspaceId, a.id),
          this.deps.runs.list(workspaceId, a.id, RUN_HISTORY_LIMIT),
        ]);
        const trend = runs
          .filter((r) => r.status !== 'running')
          .slice(0, DASHBOARD_TREND_POINTS)
          .reverse()
          .map((r) => ({
            run_id: r.id,
            started_at: r.started_at,
            recall: r.metrics?.recall ?? null,
            precision: r.metrics?.precision ?? null,
            citation_pass_rate: r.metrics?.citation_pass_rate ?? null,
          }));
        return { id: a.id, name: a.name, model: a.model, enabled: a.enabled, cases, latest: runs[0] ?? null, trend };
      }),
    );
    const recent: EvalRunSummary[] = await this.deps.runs.recent(workspaceId, DASHBOARD_RECENT_RUNS);
    return { agents: rows, recent_runs: recent };
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.deps.agents.get(workspaceId, agentId))) throw new NotFoundError('Agent not found');
  }
}

function toCompareInput(run: StoredEvalRun) {
  return {
    status: run.summary.status,
    metrics: run.summary.metrics,
    cost_usd: run.summary.cost_usd,
    duration_ms: run.summary.duration_ms,
    dataset_version: run.summary.dataset.version,
    cases: run.cases,
    results: run.results,
    config: run.config,
  };
}
