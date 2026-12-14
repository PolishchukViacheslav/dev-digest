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
import { toOwner } from '../domain/owner.js';
import type { EvalOwner, EvalOwnerRef, EvalReportServiceDeps, StoredEvalRun } from '../ports.js';

/** Every read about runs of an owner (agent or skill; a bare string is an agent id). Only `suite` runs are listed. */
export class EvalReportService {
  constructor(private readonly deps: EvalReportServiceDeps) {}

  async listRuns(workspaceId: string, ownerRef: EvalOwnerRef): Promise<EvalRunList> {
    const owner = toOwner(ownerRef);
    await this.requireOwner(workspaceId, owner);
    await this.deps.reconcileStale?.(workspaceId, owner);
    const runs = await this.deps.runs.list(workspaceId, owner, RUN_HISTORY_LIMIT);
    // A skill has no callout: its runs differ by skill version, not by agent version (spec, Calls).
    if (owner.kind === 'skill') return { runs, callout: null };
    // The rule needs per-case results, which summaries do not carry: load the two latest finished runs in full.
    const latestTwo = await Promise.all(
      runs
        .filter((r) => r.status !== 'running')
        .slice(0, 2)
        .map((r) => this.deps.runs.get(workspaceId, owner, r.id)),
    );
    const callout = computeCallout(
      latestTwo.flatMap((s) =>
        s ? [{ status: s.summary.status, agent_version: s.summary.agent_version, metrics: s.summary.metrics, results: s.results }] : [],
      ),
    );
    return { runs, callout };
  }

  async getRun(workspaceId: string, ownerRef: EvalOwnerRef, runId: string): Promise<EvalRunDetail> {
    const owner = toOwner(ownerRef);
    await this.requireOwner(workspaceId, owner);
    await this.deps.reconcileStale?.(workspaceId, owner);
    const stored = await this.deps.runs.get(workspaceId, owner, runId);
    if (!stored) throw new NotFoundError('Eval run not found');
    return { ...stored.summary, config: stored.config, results: stored.results };
  }

  async compare(
    workspaceId: string,
    ownerRef: EvalOwnerRef,
    baseId: string,
    headId: string,
  ): Promise<EvalRunComparison> {
    const owner = toOwner(ownerRef);
    await this.requireOwner(workspaceId, owner);
    await this.deps.reconcileStale?.(workspaceId, owner);
    if (baseId === headId) {
      throw new AppError('invalid_comparison', 'Pick two different runs to compare.', 422);
    }
    const [base, head] = await Promise.all([
      this.deps.runs.get(workspaceId, owner, baseId),
      this.deps.runs.get(workspaceId, owner, headId),
    ]);
    if (!base || !head) throw new NotFoundError('Eval run not found');
    // A single-case run is never compared: its dataset is one case (EP-AC43).
    if (base.kind === 'case' || head.kind === 'case') {
      throw new AppError('invalid_comparison', 'Only runs of every case can be compared.', 422);
    }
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
          this.deps.cases.countByOwner(workspaceId, a.id),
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

  private async requireOwner(workspaceId: string, owner: EvalOwner): Promise<void> {
    if (owner.kind === 'agent') {
      if (!(await this.deps.agents.get(workspaceId, owner.id))) throw new NotFoundError('Agent not found');
      return;
    }
    if (!(await this.deps.skills?.get(workspaceId, owner.id))) throw new NotFoundError('Skill not found');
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
