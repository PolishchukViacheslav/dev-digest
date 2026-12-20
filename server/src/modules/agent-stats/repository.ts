/**
 * Agent stats repository — SQL access layer.
 */

import { and, eq, gte, lt, sql, desc, sum as dbSum, count } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { StatsStore } from './ports.js';

export class AgentStatsRepository implements StatsStore {
  constructor(private db: Db) {}

  async getAgentStats(
    workspaceId: string,
    agentId: string,
    days: number,
  ): Promise<{
    agentId: string;
    agentName: string;
    agentEnabled: boolean;
    runs: StatsRow[];
    findings: Array<{
      agentId: string | null;
      severity: string;
      category: string;
      acceptedAt: Date | null;
      dismissedAt: Date | null;
    }>;
    skills: Array<{ name: string; count: number }>;
    memory: Array<{ text: string; count: number }>;
    runHistory: Array<{
      runId: string;
      ranAt: Date;
      source: 'local' | 'ci';
      repo: string | null;
      prNumber: number | null;
      costUsd: number | null;
      durationMs: number | null;
      tokensIn: number | null;
      tokensOut: number | null;
      findingsCount: number | null;
      status: string;
    }>;
  }> {
    const windowStart = new Date();
    windowStart.setUTCDate(windowStart.getUTCDate() - days);

    // Verify agent exists and belongs to workspace
    const agent = await this.db
      .select({ id: t.agents.id, name: t.agents.name, enabled: t.agents.enabled })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .limit(1);

    if (!agent.length) {
      throw new Error(`Agent not found: ${agentId}`);
    }

    const [agentRow] = agent;

    if (!agentRow) {
      throw new Error(`Agent not found: ${agentId}`);
    }

    // Get all runs for this agent in the window
    const runs = await this.db
      .select({
        runId: t.agentRuns.id,
        status: t.agentRuns.status,
        source: t.agentRuns.source,
        repoLocal: t.repos.fullName,
        repoCi: t.ciRuns.repo,
        prNumberLocal: t.pullRequests.number,
        costUsd: t.agentRuns.costUsd,
        durationMs: t.agentRuns.durationMs,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
        findingsCount: t.agentRuns.findingsCount,
        ranAt: t.agentRuns.ranAt,
      })
      .from(t.agentRuns)
      .leftJoin(t.pullRequests, eq(t.agentRuns.prId, t.pullRequests.id))
      .leftJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .leftJoin(t.ciRuns, eq(t.agentRuns.id, t.ciRuns.agentRunId))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.agentId, agentId),
          gte(t.agentRuns.ranAt, windowStart),
          sql`${t.agentRuns.status} <> 'running'`,
        ),
      )
      .orderBy(desc(t.agentRuns.ranAt));

    // Get findings for this agent in the window (local reviews only)
    const findings = await this.db
      .select({
        agentId: t.reviews.agentId,
        severity: t.findings.severity,
        category: t.findings.category,
        acceptedAt: t.findings.acceptedAt,
        dismissedAt: t.findings.dismissedAt,
      })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          eq(t.reviews.agentId, agentId),
          gte(t.reviews.createdAt, windowStart),
        ),
      );

    // Get skills from run traces
    const skillMatches = await this.db.execute(
      sql`
        SELECT DISTINCT unnest(regexp_matches(trace -> 'prompt_assembly' ->> 'skills', '### Skill: ([^\n(]+)', 'g')) as skill, COUNT(*) as cnt
        FROM run_traces
        INNER JOIN agent_runs ON run_traces.run_id = agent_runs.id
        WHERE agent_runs.workspace_id = ${workspaceId}
        AND agent_runs.agent_id = ${agentId}
        AND agent_runs.ran_at >= ${windowStart}
        GROUP BY skill
        ORDER BY cnt DESC
      `,
    );

    const skills = skillMatches && skillMatches.length > 0 ? Array.from(skillMatches).map((r: any) => ({ name: r.skill, count: r.cnt })) : [];

    // Get memory entries from run traces
    const memoryMatches = await this.db.execute(
      sql`
        SELECT substr(jsonb_array_elements(trace -> 'memory_pulled') ->> 'text', 1, 120) as text, COUNT(*) as cnt
        FROM run_traces
        INNER JOIN agent_runs ON run_traces.run_id = agent_runs.id
        WHERE agent_runs.workspace_id = ${workspaceId}
        AND agent_runs.agent_id = ${agentId}
        AND agent_runs.ran_at >= ${windowStart}
        GROUP BY text
        ORDER BY cnt DESC
      `,
    );

    const memory = memoryMatches && memoryMatches.length > 0 ? Array.from(memoryMatches).map((r: any) => ({ text: r.text, count: r.cnt })) : [];

    // Get run history (20 newest, local + CI)
    const runHistory = await this.db
      .select({
        runId: t.agentRuns.id,
        ranAt: t.agentRuns.ranAt,
        source: t.agentRuns.source,
        repoLocal: t.repos.fullName,
        repoCi: t.ciRuns.repo,
        prNumberLocal: t.pullRequests.number,
        costUsd: t.agentRuns.costUsd,
        durationMs: t.agentRuns.durationMs,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
        findingsCount: t.agentRuns.findingsCount,
        status: t.agentRuns.status,
      })
      .from(t.agentRuns)
      .leftJoin(t.pullRequests, eq(t.agentRuns.prId, t.pullRequests.id))
      .leftJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .leftJoin(t.ciRuns, eq(t.agentRuns.id, t.ciRuns.agentRunId))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.agentId, agentId),
          gte(t.agentRuns.ranAt, windowStart),
          sql`${t.agentRuns.status} <> 'running'`,
        ),
      )
      .orderBy(desc(t.agentRuns.ranAt))
      .limit(20);

    return {
      agentId: agentRow.id,
      agentName: agentRow.name,
      agentEnabled: agentRow.enabled,
      runs,
      findings,
      skills,
      memory,
      runHistory,
    };
  }

  async getAgentPerformance(
    workspaceId: string,
    days: number,
  ): Promise<{
    rows: Array<{
      agentId: string;
      agentName: string;
      agentEnabled: boolean;
      runs: number;
      runsLocal: number;
      runsCi: number;
      costUsd: number | null;
      durationMs: number | null;
      acceptedCount: number;
      dismissedCount: number;
      pendingCount: number;
      tasks: Set<string>;
      criticalCount: number;
      warningCount: number;
      suggestionCount: number;
    }>;
    prevRows: Array<{
      agentId: string;
      costUsd: number | null;
      acceptedCount: number;
      dismissedCount: number;
    }>;
    costByAgent: Array<{ agentId: string; name: string; costUsd: number }>;
    costByModel: Array<{ model: string; costUsd: number }>;
    costUnknownRuns: number;
    runsByDay: Array<{ label: string; value: number }>;
  }> {
    const windowStart = new Date();
    windowStart.setUTCDate(windowStart.getUTCDate() - days);
    const prevWindowStart = new Date();
    prevWindowStart.setUTCDate(prevWindowStart.getUTCDate() - days * 2);

    // Get all agents with runs in the window
    const agents = await this.db
      .select({
        agentId: t.agents.id,
        name: t.agents.name,
        enabled: t.agents.enabled,
      })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId));

    const rows = [];
    for (const agent of agents) {
      // Get runs for this agent in current window
      const runStats = await this.db
        .select({
          runId: t.agentRuns.id,
          source: t.agentRuns.source,
          repoLocal: t.repos.fullName,
          repoCi: t.ciRuns.repo,
          prNumberLocal: t.pullRequests.number,
          costUsd: t.agentRuns.costUsd,
          durationMs: t.agentRuns.durationMs,
        })
        .from(t.agentRuns)
        .leftJoin(t.pullRequests, eq(t.agentRuns.prId, t.pullRequests.id))
        .leftJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
        .leftJoin(t.ciRuns, eq(t.agentRuns.id, t.ciRuns.agentRunId))
        .where(
          and(
            eq(t.agentRuns.workspaceId, workspaceId),
            eq(t.agentRuns.agentId, agent.agentId),
            gte(t.agentRuns.ranAt, windowStart),
            sql`${t.agentRuns.status} <> 'running'`,
          ),
        );

      const findingStats = await this.db
        .select({
          severity: t.findings.severity,
          acceptedAt: t.findings.acceptedAt,
          dismissedAt: t.findings.dismissedAt,
        })
        .from(t.findings)
        .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
        .where(
          and(
            eq(t.reviews.workspaceId, workspaceId),
            eq(t.reviews.agentId, agent.agentId),
            gte(t.reviews.createdAt, windowStart),
          ),
        );

      // Get CI findings counts
      const ciRunStats = await this.db
        .select({
          critical: t.ciRuns.critical,
          warning: t.ciRuns.warning,
          suggestion: t.ciRuns.suggestion,
        })
        .from(t.ciRuns)
        .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
        .where(
          and(
            eq(t.ciRuns.workspaceId, workspaceId),
            eq(t.agentRuns.agentId, agent.agentId),
            gte(t.agentRuns.ranAt, windowStart),
          ),
        );

      const runsLocal = runStats.filter((r) => r.source === 'local').length;
      const runsCi = runStats.filter((r) => r.source === 'ci').length;
      const acceptedCount = findingStats.filter((f) => f.acceptedAt !== null).length;
      const dismissedCount = findingStats.filter((f) => f.dismissedAt !== null && f.acceptedAt === null).length;
      const pendingCount = findingStats.filter((f) => f.acceptedAt === null && f.dismissedAt === null).length;

      const tasks = new Set<string>();
      for (const run of runStats) {
        const repo = run.source === 'ci' ? run.repoCi : run.repoLocal;
        const prNumber = run.source === 'ci' ? null : run.prNumberLocal; // CI doesn't have PR in schema
        if (repo && prNumber) {
          tasks.add(`${repo}:${prNumber}`);
        }
      }

      const costValues = runStats.map((r) => r.costUsd).filter((c) => c !== null) as number[];
      const avgCost = costValues.length > 0 ? costValues.reduce((a, b) => a + b, 0) / costValues.length : null;

      const durationValues = runStats.map((r) => r.durationMs).filter((d) => d !== null) as number[];
      const avgDuration = durationValues.length > 0 ? Math.round(durationValues.reduce((a, b) => a + b, 0) / durationValues.length) : null;

      const criticalSum = ciRunStats.reduce((sum, r) => sum + r.critical, 0);
      const warningSum = ciRunStats.reduce((sum, r) => sum + r.warning, 0);
      const suggestionSum = ciRunStats.reduce((sum, r) => sum + r.suggestion, 0);

      rows.push({
        agentId: agent.agentId,
        agentName: agent.name,
        agentEnabled: agent.enabled,
        runs: runsLocal + runsCi,
        runsLocal,
        runsCi,
        costUsd: avgCost,
        durationMs: avgDuration,
        acceptedCount,
        dismissedCount,
        pendingCount,
        tasks,
        criticalCount: criticalSum,
        warningCount: warningSum,
        suggestionCount: suggestionSum,
      });
    }

    // Get previous period stats for comparison
    const prevRows = [];
    for (const agent of agents) {
      const findingStats = await this.db
        .select({
          acceptedAt: t.findings.acceptedAt,
          dismissedAt: t.findings.dismissedAt,
        })
        .from(t.findings)
        .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
        .where(
          and(
            eq(t.reviews.workspaceId, workspaceId),
            eq(t.reviews.agentId, agent.agentId),
            gte(t.reviews.createdAt, prevWindowStart),
            lt(t.reviews.createdAt, windowStart),
          ),
        );

      const prevCosts = await this.db
        .select({ costUsd: t.agentRuns.costUsd })
        .from(t.agentRuns)
        .where(
          and(
            eq(t.agentRuns.workspaceId, workspaceId),
            eq(t.agentRuns.agentId, agent.agentId),
            gte(t.agentRuns.ranAt, prevWindowStart),
            lt(t.agentRuns.ranAt, windowStart),
            sql`${t.agentRuns.status} <> 'running'`,
          ),
        );

      const acceptedCount = findingStats.filter((f) => f.acceptedAt !== null).length;
      const dismissedCount = findingStats.filter((f) => f.dismissedAt !== null && f.acceptedAt === null).length;
      const knownCosts = prevCosts.filter((r) => r.costUsd !== null).map((r) => r.costUsd as number);
      const costUsd = knownCosts.length > 0 ? knownCosts.reduce((a, b) => a + b, 0) / knownCosts.length : null;

      prevRows.push({
        agentId: agent.agentId,
        costUsd,
        acceptedCount,
        dismissedCount,
      });
    }

    // Cost breakdown by agent and model
    const costByAgentRows = await this.db
      .select({
        agentId: t.agentRuns.agentId,
        name: t.agents.name,
        costUsd: dbSum(t.agentRuns.costUsd),
      })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agentRuns.agentId, t.agents.id))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          gte(t.agentRuns.ranAt, windowStart),
          sql`${t.agentRuns.costUsd} IS NOT NULL`,
          sql`${t.agentRuns.status} <> 'running'`,
        ),
      )
      .groupBy(t.agentRuns.agentId, t.agents.name);

    const costByModelRows = await this.db
      .select({
        model: t.agentRuns.model,
        costUsd: dbSum(t.agentRuns.costUsd),
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          gte(t.agentRuns.ranAt, windowStart),
          sql`${t.agentRuns.costUsd} IS NOT NULL`,
          sql`${t.agentRuns.status} <> 'running'`,
        ),
      )
      .groupBy(t.agentRuns.model);

    // Count runs with unknown cost
    const unknownCostResult = await this.db
      .select({ cnt: count() })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          gte(t.agentRuns.ranAt, windowStart),
          sql`${t.agentRuns.costUsd} IS NULL`,
          sql`${t.agentRuns.status} <> 'running'`,
        ),
      );

    const costUnknownRuns = unknownCostResult[0]?.cnt ?? 0;

    // Runs by day
    const runsByDayResult = await this.db.execute(
      sql`
        SELECT DATE(ran_at AT TIME ZONE 'UTC')::text as label, COUNT(*) as value
        FROM agent_runs
        WHERE workspace_id = ${workspaceId}
        AND ran_at >= ${windowStart}
        AND status <> 'running'
        GROUP BY DATE(ran_at AT TIME ZONE 'UTC')
        ORDER BY label
      `,
    );

    const runsByDay = runsByDayResult && runsByDayResult.length > 0 ? Array.from(runsByDayResult).map((r: any) => ({ label: r.label, value: r.value })) : [];

    return {
      rows,
      prevRows,
      costByAgent: costByAgentRows
        .filter((r) => r.agentId !== null)
        .map((r) => ({ agentId: r.agentId as string, name: r.name ?? '', costUsd: r.costUsd ?? 0 })),
      costByModel: costByModelRows.map((r) => ({ model: r.model ?? '', costUsd: r.costUsd ?? 0 })),
      costUnknownRuns,
      runsByDay,
    };
  }
}
