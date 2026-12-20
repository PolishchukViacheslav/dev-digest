/**
 * Agent stats service — orchestrates data retrieval and calculations.
 */

import type { AgentStats, AgentPerformance, AgentStatsRow, AgentRunRow } from '@devdigest/shared';
import type { StatsStore } from './ports.js';
import * as domain from './domain.js';

export interface AgentStatsServiceDeps {
  store: StatsStore;
}

export class AgentStatsService {
  constructor(private deps: AgentStatsServiceDeps) {}

  async stats(workspaceId: string, agentId: string, days = 30): Promise<AgentStats> {
    const data = await this.deps.store.getAgentStats(workspaceId, agentId, days);

    // Calculate acceptance rate
    const accepted = data.findings.filter((f) => f.acceptedAt !== null).length;
    const dismissed = data.findings.filter((f) => f.dismissedAt !== null && f.acceptedAt === null).length;
    const pending = data.findings.filter((f) => f.acceptedAt === null && f.dismissedAt === null).length;
    const accept_rate = domain.acceptRate(accepted, dismissed);

    // Classify runs
    const runsLocal = data.runs.filter((r: any) => r.source === 'local').length;
    const runsCi = data.runs.filter((r: any) => r.source === 'ci').length;

    // Findings by severity
    const findingsBySeverity = {
      CRITICAL: data.findings.filter((f) => f.severity === 'CRITICAL').length,
      WARNING: data.findings.filter((f) => f.severity === 'WARNING').length,
      SUGGESTION: data.findings.filter((f) => f.severity === 'SUGGESTION').length,
    };

    // Run history (formatted as AgentRunRow[])
    const history: AgentRunRow[] = data.runHistory.map((r: any) => ({
      run_id: r.runId,
      ran_at: r.ranAt?.toISOString?.() ?? r.ranAt,
      source: r.source,
      repo: r.source === 'ci' ? r.repoCi : r.repoLocal,
      pr_number: r.source === 'ci' ? null : r.prNumberLocal,
      tokens: r.tokensIn && r.tokensOut ? r.tokensIn + r.tokensOut : null,
      cost_usd: r.costUsd,
      findings_count: r.findingsCount,
      status: r.status,
    }));

    // Top skills
    const topSkills = domain.topByShare(data.skills, 5);

    // Top memory
    const topMemory = domain.topByShare(data.memory, 5).map((m: any) => ({
      text: m.name,
      share: m.share,
    }));

    // Task count (unique repo:pr pairs from run history)
    const tasks = new Set<string>();
    for (const run of data.runHistory) {
      const repo = run.source === 'ci' ? run.repoCi : run.repoLocal;
      const prNumber = run.source === 'ci' ? null : run.prNumberLocal;
      if (repo && prNumber) {
        tasks.add(`${repo}:${prNumber}`);
      }
    }

    // Runs by day
    const dayPoints = new Map<string, number>();
    for (const run of data.runs) {
      const date = run.ranAt?.toISOString?.().split('T')[0] ?? '';
      dayPoints.set(date, (dayPoints.get(date) ?? 0) + 1);
    }
    const runs_by_day = domain.daySeriesFilled(Array.from(dayPoints, ([label, value]) => ({ label, value })), days);

    // Findings by week (not easily computed from rows, so return empty for now)
    const findings_by_week = domain.weekSeriesFilled([]);

    // Findings by category
    const categoryMap = new Map<string, number>();
    for (const f of data.findings) {
      categoryMap.set(f.category, (categoryMap.get(f.category) ?? 0) + 1);
    }
    const findings_by_category = Array.from(categoryMap, ([category, count]) => ({ category, count }));

    // Costs
    const costs = data.runs.map((r: any) => r.costUsd).filter((c) => c !== null) as number[];
    const totalCost = costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null;
    const avgCost = domain.averageCost(data.runs.map((r: any) => r.costUsd));
    const latencies = data.runs.map((r: any) => r.durationMs).filter((d) => d !== null) as number[];
    const avgLatency = domain.averageLatency(latencies);

    // Trend (last run costs for sparkline)
    const trend = data.runHistory
      .slice(0, 10)
      .reverse()
      .map((r: any, i: number) => ({
        label: `run_${i}`,
        value: r.costUsd ?? 0,
      }));

    return {
      agent_id: data.agentId,
      agent_name: data.agentName,
      window_days: days,
      runs_local: runsLocal,
      runs_ci: runsCi,
      runs: data.runs.length,
      last_run_at: data.runHistory[0]?.ranAt?.toISOString?.() ?? null,
      findings_total: data.findings.length,
      accepted,
      dismissed,
      pending,
      accept_rate,
      dismiss_rate: dismissed === 0 ? null : dismissed / (accepted + dismissed),
      avg_findings_per_run: data.runs.length === 0 ? null : data.findings.length / data.runs.length,
      total_cost_usd: totalCost,
      avg_cost_usd: avgCost,
      avg_latency_ms: avgLatency,
      avg_cost_prev_usd: null,
      accept_rate_prev: null,
      findings_by_severity: findingsBySeverity,
      runs_by_day,
      findings_by_week,
      findings_by_category,
      top_skills: topSkills.map((s: any) => ({ name: s.name, share: s.share })),
      top_memory: topMemory,
      task_count: tasks.size,
      run_history: history,
      trend,
    };
  }

  async performance(workspaceId: string, days = 30): Promise<AgentPerformance> {
    const data = await this.deps.store.getAgentPerformance(workspaceId, days);
    const prevRowsMap = new Map(data.prevRows.map((r: any) => [r.agentId, r]));

    // Map rows to AgentStatsRow
    const agents: AgentStatsRow[] = data.rows.map((r: any) => {
      const prevRow = prevRowsMap.get(r.agentId);
      const accept_rate = domain.acceptRate(r.acceptedCount, r.dismissedCount);
      const accept_rate_prev = prevRow ? domain.acceptRate(prevRow.acceptedCount, prevRow.dismissedCount) : null;

      return {
        agent_id: r.agentId,
        name: r.agentName,
        enabled: r.agentEnabled,
        runs: r.runs,
        runs_local: r.runsLocal,
        runs_ci: r.runsCi,
        avg_cost_usd: r.costUsd,
        avg_duration_ms: r.durationMs,
        accepted: r.acceptedCount,
        dismissed: r.dismissedCount,
        pending: r.pendingCount,
        accept_rate,
        accept_rate_prev,
        cost_usd_prev: prevRow?.costUsd ?? null,
      };
    });

    // Check comparability
    const taskSets = data.rows.map((r: any) => ({
      agentId: r.agentId,
      tasks: r.tasks,
    }));
    const { comparable, sharedCount } = domain.checkComparability(taskSets);

    // Summary stats
    const totalRuns = data.rows.reduce((sum: number, r: any) => sum + r.runs, 0);
    const totalCosts = data.costByAgent.map((c: any) => c.costUsd).reduce((a: number, b: number) => a + b, 0);
    const prevTotalCosts = data.prevRows
      .map((r: any) => r.costUsd)
      .filter((c: any) => c !== null)
      .reduce((a: number, b: number) => a + b, 0);

    const allAccepted = data.rows.reduce((sum: number, r: any) => sum + r.acceptedCount, 0);
    const allDismissed = data.rows.reduce((sum: number, r: any) => sum + r.dismissedCount, 0);
    const accept_rate_avg = domain.acceptRate(allAccepted, allDismissed);

    // Most active agent
    const mostActive = data.rows.length > 0 ? [...data.rows].sort((a: any, b: any) => b.runs - a.runs)[0] : null;
    const most_active_agent = mostActive
      ? {
          agent_id: mostActive.agentId,
          name: mostActive.agentName,
          runs: mostActive.runs,
          accept_rate: domain.acceptRate(mostActive.acceptedCount, mostActive.dismissedCount),
        }
      : null;

    // Cost breakdown
    const costByAgentFormatted = data.costByAgent.map((c: any) => ({
      label: c.agentId && c.name ? c.name : c.agentId ? 'Deleted agent' : 'Unknown',
      usd: c.costUsd,
    }));

    const costByModelFormatted = data.costByModel.map((c: any) => ({
      label: c.model || 'Unknown model',
      usd: c.costUsd,
    }));

    // Runs by day
    const runs_by_day = domain.daySeriesFilled(data.runsByDay, days);

    return {
      agents,
      comparable,
      shared_task_count: sharedCount,
      runs_total: totalRuns,
      cost_total_usd: totalCosts > 0 ? totalCosts : null,
      cost_total_prev_usd: prevTotalCosts > 0 ? prevTotalCosts : null,
      accept_rate_avg,
      most_active_agent,
      cost_by_agent: costByAgentFormatted,
      cost_by_model: costByModelFormatted,
      cost_unknown_runs: data.costUnknownRuns,
      runs_by_day,
    };
  }
}
