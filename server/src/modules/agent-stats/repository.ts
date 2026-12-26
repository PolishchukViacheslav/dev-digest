/**
 * Agent stats repository — SQL access layer (driven infrastructure, R4).
 *
 * Every query is scoped by workspace. Runs and findings come back as domain
 * records (mapper.ts); the service does the aggregation.
 *
 * CI runs: `agent_runs` holds one row per ingested CI run (source 'ci') with its
 * model, cost, duration and tokens; the repository, PR number and findings of a
 * CI run live in `ci_runs` (one row per agent run).
 */

import { and, desc, eq, gte, isNotNull, max, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { StatsAgent, StatsFinding, StatsRun, StatsRunQuery, StatsStore, UsageCount } from './ports.js';
import { toCiFindings, toStatsRun, toStudioFinding, toUsageCounts } from './mapper.js';

/** `### Skill: <name> (<type>)` headings in `prompt_assembly.skills` (local and CI traces). */
const SKILL_HEADING_RE = '### Skill: ([^\n(]+)';

const notRunning = sql`${t.agentRuns.status} IS DISTINCT FROM 'running'`;

const runColumns = {
  runId: t.agentRuns.id,
  agentId: t.agentRuns.agentId,
  source: t.agentRuns.source,
  status: t.agentRuns.status,
  // local runs: the reviewed PR; CI runs: the ci_runs row (task = repository + PR number, Q22)
  repo: sql<string | null>`coalesce(${t.repos.fullName}, ${t.ciRuns.repo})`,
  prNumber: sql<number | null>`coalesce(${t.pullRequests.number}, ${t.ciRuns.prNumber})`,
  model: t.agentRuns.model,
  costUsd: t.agentRuns.costUsd,
  durationMs: t.agentRuns.durationMs,
  tokensIn: t.agentRuns.tokensIn,
  tokensOut: t.agentRuns.tokensOut,
  findingsCount: sql<number | null>`coalesce(${t.agentRuns.findingsCount}, ${t.ciRuns.critical} + ${t.ciRuns.warning} + ${t.ciRuns.suggestion})`,
  ranAt: t.agentRuns.ranAt,
};

export class AgentStatsRepository implements StatsStore {
  constructor(private db: Db) {}

  async findAgent(workspaceId: string, agentId: string): Promise<StatsAgent | null> {
    const [row] = await this.db
      .select({ id: t.agents.id, name: t.agents.name, enabled: t.agents.enabled })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .limit(1);
    return row ?? null;
  }

  async listAgents(workspaceId: string): Promise<StatsAgent[]> {
    return this.db
      .select({ id: t.agents.id, name: t.agents.name, enabled: t.agents.enabled })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(t.agents.name);
  }

  private runsQuery(where: SQL | undefined) {
    return this.db
      .select(runColumns)
      .from(t.agentRuns)
      .leftJoin(t.pullRequests, eq(t.agentRuns.prId, t.pullRequests.id))
      .leftJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .leftJoin(t.ciRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .where(where)
      .orderBy(desc(t.agentRuns.ranAt));
  }

  async listRuns(workspaceId: string, query: StatsRunQuery): Promise<StatsRun[]> {
    const rows = await this.runsQuery(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        query.agentId !== undefined ? eq(t.agentRuns.agentId, query.agentId) : undefined,
        gte(t.agentRuns.ranAt, query.since),
        notRunning,
      ),
    );
    return rows.map(toStatsRun);
  }

  async recentRuns(workspaceId: string, agentId: string, limit: number): Promise<StatsRun[]> {
    const rows = await this.runsQuery(
      and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.agentId, agentId), notRunning),
    ).limit(limit);
    return rows.map(toStatsRun);
  }

  async listFindings(workspaceId: string, query: StatsRunQuery): Promise<StatsFinding[]> {
    const studio = await this.db
      .select({
        agentId: t.reviews.agentId,
        severity: t.findings.severity,
        category: t.findings.category,
        at: t.reviews.createdAt,
        acceptedAt: t.findings.acceptedAt,
        dismissedAt: t.findings.dismissedAt,
      })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          query.agentId !== undefined ? eq(t.reviews.agentId, query.agentId) : undefined,
          gte(t.reviews.createdAt, query.since),
        ),
      );

    const ci = await this.db
      .select({ agentId: t.agentRuns.agentId, at: t.agentRuns.ranAt, findings: t.ciRuns.findings })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.agentRuns.workspaceId, workspaceId),
          query.agentId !== undefined ? eq(t.agentRuns.agentId, query.agentId) : undefined,
          gte(t.agentRuns.ranAt, query.since),
        ),
      );

    return [...studio.map(toStudioFinding), ...ci.flatMap(toCiFindings)];
  }

  async lastRunByAgent(workspaceId: string): Promise<Array<{ agentId: string; ranAt: Date }>> {
    const rows = await this.db
      .select({ agentId: t.agentRuns.agentId, ranAt: max(t.agentRuns.ranAt) })
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.workspaceId, workspaceId), isNotNull(t.agentRuns.agentId), notRunning))
      .groupBy(t.agentRuns.agentId);
    const out: Array<{ agentId: string; ranAt: Date }> = [];
    for (const r of rows) {
      if (r.agentId !== null && r.ranAt !== null) out.push({ agentId: r.agentId, ranAt: new Date(r.ranAt) });
    }
    return out;
  }

  // Raw `db.execute` does not serialise Date parameters (postgres-js throws ERR_INVALID_ARG_TYPE),
  // so the bound is passed as ISO text and cast in SQL.
  async skillUsage(workspaceId: string, agentId: string, since: Date): Promise<UsageCount[]> {
    const rows = await this.db.execute(sql`
      SELECT btrim((rm.g)[1]) AS label, count(DISTINCT rt.run_id)::int AS runs
      FROM run_traces rt
      JOIN agent_runs ar ON ar.id = rt.run_id
      CROSS JOIN LATERAL regexp_matches(coalesce(rt.trace #>> '{prompt_assembly,skills}', ''), ${SKILL_HEADING_RE}, 'g') AS rm(g)
      WHERE ar.workspace_id = ${workspaceId}
        AND ar.agent_id = ${agentId}
        AND ar.ran_at >= ${since.toISOString()}::timestamptz
        AND ar.status IS DISTINCT FROM 'running'
      GROUP BY 1
      ORDER BY runs DESC, label
    `);
    return toUsageCounts(rows as Iterable<Record<string, unknown>>);
  }

  // One item per memory ENTRY: `memory_pulled` items carry the entry id (local and CI traces alike), so an
  // entry edited between runs counts once, under its newest text. Traces stored before ids existed
  // ({ pr, text }) fall back to their text.
  async memoryUsage(workspaceId: string, agentId: string, since: Date): Promise<UsageCount[]> {
    const rows = await this.db.execute(sql`
      SELECT (array_agg(left(e.value ->> 'text', 120) ORDER BY ar.ran_at DESC, ar.id))[1] AS label,
             count(DISTINCT rt.run_id)::int AS runs
      FROM run_traces rt
      JOIN agent_runs ar ON ar.id = rt.run_id
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(rt.trace -> 'memory_pulled') = 'array' THEN rt.trace -> 'memory_pulled' ELSE '[]'::jsonb END
      ) AS e(value)
      WHERE ar.workspace_id = ${workspaceId}
        AND ar.agent_id = ${agentId}
        AND ar.ran_at >= ${since.toISOString()}::timestamptz
        AND ar.status IS DISTINCT FROM 'running'
        AND jsonb_typeof(e.value) = 'object'
        AND coalesce(e.value ->> 'text', '') <> ''
      GROUP BY coalesce('id:' || nullif(e.value ->> 'id', ''), 'text:' || left(e.value ->> 'text', 120))
      ORDER BY runs DESC, label
    `);
    return toUsageCounts(rows as Iterable<Record<string, unknown>>);
  }
}
