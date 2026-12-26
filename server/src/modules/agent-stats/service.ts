/**
 * Agent stats service — loads runs and findings through the StatsStore port and
 * computes the Stats tab (GET /agents/:id/stats) and Agent Performance
 * (GET /agent-performance) responses. CI runs count in runs, tasks, cost,
 * duration and findings; the accept rate counts only studio-triaged findings (Q5).
 */

import type { AgentPerformance, AgentRunRow, AgentStats, AgentStatsRow } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { StatsStore } from './ports.js';
import {
  DELETED_AGENT_LABEL,
  RECENT_RUNS_LIMIT,
  RUN_HISTORY_LIMIT,
  TOP_USAGE_LIMIT,
  TREND_RUNS_LIMIT,
  UNKNOWN_MODEL_LABEL,
} from './constants.js';
import * as domain from './domain.js';
import type { StatsFinding, StatsRun } from './domain.js';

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
    findings_count: r.findingsCount,
    status: r.status,
  };
}

/** Split loaded rows into the current period and the previous one. */
function splitPeriods<T>(items: T[], at: (i: T) => Date, w: domain.StatsWindow): { current: T[]; previous: T[] } {
  return { current: domain.within(items, at, w.start), previous: domain.within(items, at, w.prevStart, w.start) };
}

export class AgentStatsService {
  constructor(private deps: AgentStatsServiceDeps) {}

  async stats(workspaceId: string, agentId: string, days = 30): Promise<AgentStats> {
    const { store } = this.deps;
    const agent = await store.findAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');

    const now = new Date();
    const w = domain.statsWindow(now, days);
    const [runsLoaded, findingsLoaded, history, skills, memory] = await Promise.all([
      store.listRuns(workspaceId, { agentId, since: w.prevStart }),
      store.listFindings(workspaceId, { agentId, since: w.since }),
      store.recentRuns(workspaceId, agentId, RUN_HISTORY_LIMIT),
      store.skillUsage(workspaceId, agentId, w.start),
      store.memoryUsage(workspaceId, agentId, w.start),
    ]);

    const runs = splitPeriods(runsLoaded, (r) => r.ranAt, w);
    const findings = splitPeriods(findingsLoaded, (f) => f.at, w);
    const triage = domain.triageCounts(findings.current);
    const triagePrev = domain.triageCounts(findings.previous);
    const runCount = runs.current.length;

    const knownCostRuns = history.filter((r) => r.costUsd !== null).slice(0, TREND_RUNS_LIMIT).reverse();

    return {
      agent_id: agent.id,
      agent_name: agent.name,
      window_days: days,
      runs_local: runs.current.filter((r) => r.source === 'local').length,
      runs_ci: runs.current.filter((r) => r.source === 'ci').length,
      runs: runCount,
      last_run_at: history[0]?.ranAt.toISOString() ?? null,
      findings_total: findings.current.length,
      accepted: triage.accepted,
      dismissed: triage.dismissed,
      pending: triage.untriaged,
      accept_rate: domain.acceptRate(triage.accepted, triage.dismissed),
      dismiss_rate: domain.acceptRate(triage.dismissed, triage.accepted),
      avg_findings_per_run: runCount === 0 ? null : findings.current.length / runCount,
      total_cost_usd: domain.sumKnown(runs.current.map((r) => r.costUsd)),
      avg_cost_usd: domain.averageCost(runs.current.map((r) => r.costUsd)),
      avg_latency_ms: domain.averageLatency(runs.current.map((r) => r.durationMs)),
      avg_cost_prev_usd: domain.averageCost(runs.previous.map((r) => r.costUsd)),
      accept_rate_prev: domain.acceptRate(triagePrev.accepted, triagePrev.dismissed),
      findings_by_severity: domain.findingsBySeverity(findings.current),
      runs_by_day: domain.runsByDay(runs.current, days, now),
      findings_by_week: domain.findingsByWeek(findingsLoaded, now),
      findings_by_category: domain.findingsByCategory(findings.current),
      top_skills: domain
        .topByRunShare(skills, runCount, TOP_USAGE_LIMIT)
        .map((s) => ({ name: s.label, share: s.share })),
      top_memory: domain
        .topByRunShare(memory, runCount, TOP_USAGE_LIMIT)
        .map((m) => ({ text: domain.memoryLabel(m.label), share: m.share })),
      task_count: domain.taskSet(runs.current).size,
      run_history: history.map(toRunRow),
      trend: knownCostRuns.map((r) => ({ label: r.ranAt.toISOString(), value: r.costUsd as number })),
    };
  }

  async performance(workspaceId: string, days = 30): Promise<AgentPerformance> {
    const { store } = this.deps;
    const now = new Date();
    const w = domain.statsWindow(now, days);
    const [agents, runsLoaded, findingsLoaded, lastRuns] = await Promise.all([
      store.listAgents(workspaceId),
      store.listRuns(workspaceId, { since: w.prevStart }),
      store.listFindings(workspaceId, { since: w.prevStart }),
      store.lastRunByAgent(workspaceId),
    ]);

    const runs = splitPeriods(runsLoaded, (r) => r.ranAt, w);
    const findings = splitPeriods(findingsLoaded, (f) => f.at, w);
    const lastRunAt = new Map(lastRuns.map((l) => [l.agentId, l.ranAt]));
    const byAgent = <T extends { agentId: string | null }>(items: T[], id: string) => items.filter((i) => i.agentId === id);

    const rows: Array<AgentStatsRow & { tasks: Set<string> }> = agents.map((agent) => {
      const agentRuns: StatsRun[] = byAgent(runs.current, agent.id);
      const prevRuns: StatsRun[] = byAgent(runs.previous, agent.id);
      const triage = domain.triageCounts(byAgent<StatsFinding>(findings.current, agent.id));
      const triagePrev = domain.triageCounts(byAgent<StatsFinding>(findings.previous, agent.id));
      const tasks = domain.taskSet(agentRuns);
      return {
        agent_id: agent.id,
        name: agent.name,
        enabled: agent.enabled,
        runs: agentRuns.length,
        runs_local: agentRuns.filter((r) => r.source === 'local').length,
        runs_ci: agentRuns.filter((r) => r.source === 'ci').length,
        avg_cost_usd: domain.averageCost(agentRuns.map((r) => r.costUsd)),
        avg_duration_ms: domain.averageLatency(agentRuns.map((r) => r.durationMs)),
        accepted: triage.accepted,
        dismissed: triage.dismissed,
        pending: triage.untriaged,
        accept_rate: domain.acceptRate(triage.accepted, triage.dismissed),
        accept_rate_prev: domain.acceptRate(triagePrev.accepted, triagePrev.dismissed),
        cost_usd_prev: domain.averageCost(prevRuns.map((r) => r.costUsd)),
        task_count: tasks.size,
        last_run_at: lastRunAt.get(agent.id)?.toISOString() ?? null,
        recent: agentRuns.slice(0, RECENT_RUNS_LIMIT).map((r) => ({
          ran_at: r.ranAt.toISOString(),
          duration_ms: r.durationMs,
          cost_usd: r.costUsd,
        })),
        tasks,
      };
    });

    // Comparability only among agents that reviewed something in the period (CI-AC33).
    const active = rows.filter((r) => r.runs > 0);
    const { comparable, sharedCount } = domain.checkComparability(
      active.map((r) => ({ agentId: r.agent_id, tasks: r.tasks })),
    );

    const pooled = domain.triageCounts(findings.current);
    const mostActive = [...active].sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name))[0];
    const agentNames = new Map(agents.map((a) => [a.id, a.name]));

    return {
      window_days: days,
      agents: rows
        .map(({ tasks: _tasks, ...row }) => row)
        .sort(
          (a, b) =>
            (b.accept_rate ?? -1) - (a.accept_rate ?? -1) || b.runs - a.runs || a.name.localeCompare(b.name),
        ),
      comparable,
      shared_task_count: sharedCount,
      runs_total: runs.current.length,
      cost_total_usd: domain.sumKnown(runs.current.map((r) => r.costUsd)),
      cost_total_prev_usd: domain.sumKnown(runs.previous.map((r) => r.costUsd)),
      accept_rate_avg: domain.acceptRate(pooled.accepted, pooled.dismissed),
      most_active_agent: mostActive
        ? {
            agent_id: mostActive.agent_id,
            name: mostActive.name,
            runs: mostActive.runs,
            accept_rate: mostActive.accept_rate,
          }
        : null,
      cost_by_agent: domain.costByAgent(runs.current, agentNames, DELETED_AGENT_LABEL),
      cost_by_model: domain.costByModel(runs.current, UNKNOWN_MODEL_LABEL),
      cost_unknown_runs: runs.current.filter((r) => r.costUsd === null).length,
      runs_by_day: domain.runsByDay(runs.current, days, now),
    };
  }
}
