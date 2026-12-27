/**
 * Agent stats service — loads runs and findings of `[previous_start, end)` once through the
 * StatsStore port and computes the Stats tab (GET /agents/:id/stats) and Agent Performance
 * (GET /agent-performance). Both build every per-agent figure with `agentFigures` (APD-AC18);
 * the cost summary and both breakdowns are computed over the same counted runs (APD-AC9).
 * CI runs count in runs, tasks, cost, duration and findings; the accept rate counts only
 * studio-triaged findings (Q5). The window arrives resolved (R6): nothing is re-validated here.
 */

import type { AgentPerformance, AgentRunRow, AgentStats, AgentStatsRow } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { StatsStore } from './ports.js';
import { RECENT_RUNS_LIMIT, RUN_HISTORY_LIMIT, TOP_USAGE_LIMIT, TREND_RUNS_LIMIT } from './constants.js';
import * as domain from './domain.js';
import type { StatsFinding, StatsRun } from './domain.js';
import { costByAgent, costByModel, costSummary, runCostSource } from './domain/cost.js';
import { agentFigures, mostActiveAgent, pooledTotals, type AgentFigures } from './domain/figures.js';
import { runsSeries, severityBuckets } from './domain/series.js';
import { toContractWindow, type ResolvedWindow } from './domain/window.js';

export interface AgentStatsServiceDeps {
  store: StatsStore;
}

function toRunRow(r: StatsRun): AgentRunRow {
  return {
    run_id: r.runId,
    ran_at: r.ranAt.toISOString(),
    source: r.source,
    repo: r.repo,
    pr_number: r.prNumber,
    tokens: domain.runTokens(r),
    cost_usd: r.costUsd,
    cost_source: runCostSource(r),
    findings_count: r.findingsCount,
    status: r.status,
  };
}

const newestFirst = (a: StatsRun, b: StatsRun) => b.ranAt.getTime() - a.ranAt.getTime();

/** Split loaded rows into the window `[start, end)` and the previous span `[previousStart, start)`. */
function splitPeriods<T>(items: T[], at: (i: T) => Date, w: ResolvedWindow): { current: T[]; previous: T[] } {
  return {
    current: domain.within(items, at, w.start, w.end),
    previous: domain.within(items, at, w.previousStart, w.start),
  };
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

export class AgentStatsService {
  constructor(private deps: AgentStatsServiceDeps) {}

  async stats(workspaceId: string, agentId: string, w: ResolvedWindow): Promise<AgentStats> {
    const { store } = this.deps;
    const agent = await store.findAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');

    const range = { since: w.start, until: w.end };
    const load = { agentId, since: w.previousStart, until: w.end };
    const [runsLoaded, findingsLoaded, skills, memory, since] = await Promise.all([
      store.listRuns(workspaceId, load),
      store.listFindings(workspaceId, load),
      store.skillUsage(workspaceId, agentId, range),
      store.memoryUsage(workspaceId, agentId, range),
      store.earliestRunAt(workspaceId, agentId),
    ]);

    const runs = splitPeriods(runsLoaded, (r) => r.ranAt, w);
    const findings = splitPeriods(findingsLoaded, (f) => f.at, w);
    const f = agentFigures({
      runs: runs.current,
      prevRuns: runs.previous,
      findings: findings.current,
      prevFindings: findings.previous,
    });
    const history = [...runs.current].sort(newestFirst);
    const trendRuns = history.filter((r) => r.costUsd !== null).slice(0, TREND_RUNS_LIMIT).reverse();

    return {
      agent_id: agent.id,
      agent_name: agent.name,
      window_days: w.days,
      window: toContractWindow(w),
      data_since: iso(since),
      small_sample: f.smallSample,
      runs_local: f.runsLocal,
      runs_ci: f.runsCi,
      runs: f.runs,
      last_run_at: iso(f.lastRunAt),
      findings_total: f.findingsTotal,
      accepted: f.accepted,
      dismissed: f.dismissed,
      pending: f.pending,
      accept_rate: f.acceptRate,
      dismiss_rate: domain.acceptRate(f.dismissed, f.accepted),
      avg_findings_per_run: f.runs === 0 ? null : f.findingsTotal / f.runs,
      total_cost_usd: f.cost.total_usd,
      avg_cost_usd: f.avgCostUsd,
      avg_latency_ms: f.avgDurationMs,
      avg_cost_prev_usd: f.avgCostPrevUsd,
      accept_rate_prev: f.acceptRatePrev,
      cost: f.cost,
      findings_by_severity: domain.findingsBySeverity(findings.current),
      runs_series: runsSeries(runs.current, w),
      findings_by_bucket: severityBuckets(findings.current, w),
      findings_by_category: domain.findingsByCategory(findings.current),
      top_skills: domain.topByRunShare(skills, f.runs, TOP_USAGE_LIMIT).map((s) => ({ name: s.label, share: s.share })),
      top_memory: domain
        .topByRunShare(memory, f.runs, TOP_USAGE_LIMIT)
        .map((m) => ({ text: domain.memoryLabel(m.label), share: m.share })),
      task_count: f.tasks.size,
      run_history: history.slice(0, RUN_HISTORY_LIMIT).map(toRunRow),
      trend: trendRuns.map((r) => ({ label: r.ranAt.toISOString(), value: r.costUsd as number })),
    };
  }

  async performance(workspaceId: string, w: ResolvedWindow): Promise<AgentPerformance> {
    const { store } = this.deps;
    const load = { since: w.previousStart, until: w.end };
    const [agents, runsLoaded, findingsLoaded, since] = await Promise.all([
      store.listAgents(workspaceId),
      store.listRuns(workspaceId, load),
      store.listFindings(workspaceId, load),
      store.earliestRunAt(workspaceId),
    ]);

    const runs = splitPeriods(runsLoaded, (r) => r.ranAt, w);
    const findings = splitPeriods(findingsLoaded, (f) => f.at, w);
    const byAgent = <T extends { agentId: string | null }>(items: T[], id: string) => items.filter((i) => i.agentId === id);
    const agentIds = new Set(agents.map((a) => a.id));

    const figures = new Map<string, AgentFigures>();
    const rows: AgentStatsRow[] = agents.map((agent) => {
      const agentRuns = byAgent<StatsRun>(runs.current, agent.id).sort(newestFirst);
      const f = agentFigures({
        runs: agentRuns,
        prevRuns: byAgent<StatsRun>(runs.previous, agent.id),
        findings: byAgent<StatsFinding>(findings.current, agent.id),
        prevFindings: byAgent<StatsFinding>(findings.previous, agent.id),
      });
      figures.set(agent.id, f);
      return {
        agent_id: agent.id,
        name: agent.name,
        enabled: agent.enabled,
        runs: f.runs,
        runs_local: f.runsLocal,
        runs_ci: f.runsCi,
        avg_cost_usd: f.avgCostUsd,
        avg_duration_ms: f.avgDurationMs,
        cost: f.cost,
        accepted: f.accepted,
        dismissed: f.dismissed,
        pending: f.pending,
        accept_rate: f.acceptRate,
        accept_rate_prev: f.acceptRatePrev,
        decided_prev: f.decidedPrev,
        small_sample: f.smallSample,
        cost_usd_prev: f.avgCostPrevUsd,
        task_count: f.tasks.size,
        last_run_at: iso(f.lastRunAt),
        recent: agentRuns.slice(0, RECENT_RUNS_LIMIT).map((r) => ({
          ran_at: r.ranAt.toISOString(),
          duration_ms: r.durationMs,
          cost_usd: r.costUsd,
          cost_source: runCostSource(r),
        })),
      };
    });

    // Comparability only among agents that reviewed something in the window (CI-AC33).
    const active = rows.filter((r) => r.runs > 0);
    const { comparable, sharedCount } = domain.checkComparability(
      active.map((r) => ({ agentId: r.agent_id, tasks: (figures.get(r.agent_id) as AgentFigures).tasks })),
    );

    const totals = pooledTotals(findings.current);
    const cost = costSummary(runs.current);
    const top = mostActiveAgent(rows.map((r) => ({ agentId: r.agent_id, name: r.name, runs: r.runs, row: r })));

    return {
      window_days: w.days,
      window: toContractWindow(w),
      data_since: iso(since),
      agent_count: agents.length,
      deleted_agent_runs: runs.current.filter((r) => r.agentId === null || !agentIds.has(r.agentId)).length,
      agents: [...rows].sort((a, b) => a.name.localeCompare(b.name) || a.agent_id.localeCompare(b.agent_id)),
      comparable,
      shared_task_count: sharedCount,
      runs_total: runs.current.length,
      runs_series: runsSeries(runs.current, w),
      cost_total_usd: cost.total_usd,
      cost_total_prev_usd: domain.sumKnown(runs.previous.map((r) => r.costUsd)),
      cost,
      totals,
      accept_rate_avg: totals.accept_rate,
      most_active_agent: top
        ? {
            agent_id: top.row.agent_id,
            name: top.row.name,
            runs: top.row.runs,
            accepted: top.row.accepted,
            dismissed: top.row.dismissed,
            accept_rate: top.row.accept_rate,
            small_sample: top.row.small_sample,
          }
        : null,
      cost_by_agent: costByAgent(runs.current, agents),
      cost_by_model: costByModel(runs.current),
      cost_unknown_runs: cost.runs_without_cost,
    };
  }
}
