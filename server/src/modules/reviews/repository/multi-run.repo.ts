import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentColumnFinding, Severity } from '@devdigest/shared';
import type { DoneRunSample } from '../domain/estimates.js';
import type { GroupFinding } from '../domain/finding-groups.js';
import {
  normalizeStatus,
  type MultiRunAggregate,
  type MultiRunListRow,
  type RunFact,
} from '../domain/multi-run.js';

function pushTo<V>(map: Map<string, V[]>, key: string, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Agent set of a multi-run: one agent run is created per entry, in this order. */
export interface NewMultiRun {
  workspaceId: string;
  prId: string;
  agents: { agentId: string; provider: string | null; model: string | null }[];
}

/**
 * Create the multi-agent run and its agent runs in ONE transaction (all or nothing). Each run gets
 * a `ran_at` one millisecond after the previous one, so creation order stays readable from the
 * rows (inside a transaction `now()` is the same for every insert).
 */
export async function createMultiRunWithRuns(
  db: Db,
  input: NewMultiRun,
): Promise<{ multiRunId: string; runIds: string[] }> {
  return db.transaction(async (tx) => {
    const base = Date.now();
    const [multi] = await tx
      .insert(t.multiAgentRuns)
      .values({ workspaceId: input.workspaceId, prId: input.prId, ranAt: new Date(base) })
      .returning({ id: t.multiAgentRuns.id });
    const multiRunId = multi!.id;
    const runIds: string[] = [];
    for (const [i, a] of input.agents.entries()) {
      const [row] = await tx
        .insert(t.agentRuns)
        .values({
          workspaceId: input.workspaceId,
          agentId: a.agentId,
          prId: input.prId,
          provider: a.provider,
          model: a.model,
          status: 'running',
          source: 'local',
          multiRunId,
          ranAt: new Date(base + i),
        })
        .returning({ id: t.agentRuns.id });
      runIds.push(row!.id);
    }
    return { multiRunId, runIds };
  });
}

/** The multi-agent run an agent run belongs to; null for a single or legacy run. */
export async function multiRunIdOfRun(db: Db, runId: string): Promise<string | null> {
  const [row] = await db
    .select({ multiRunId: t.agentRuns.multiRunId })
    .from(t.agentRuns)
    .where(eq(t.agentRuns.id, runId));
  return row?.multiRunId ?? null;
}

/** The newest multi-agent runs of the workspace (newest first), with their runs' statuses. */
export async function listRecentMultiRuns(db: Db, workspaceId: string, limit: number): Promise<MultiRunListRow[]> {
  const parents = await db
    .select({
      id: t.multiAgentRuns.id,
      prId: t.multiAgentRuns.prId,
      ranAt: t.multiAgentRuns.ranAt,
      prNumber: t.pullRequests.number,
      prTitle: t.pullRequests.title,
      repoFullName: t.repos.fullName,
    })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
    .where(eq(t.multiAgentRuns.workspaceId, workspaceId))
    .orderBy(desc(t.multiAgentRuns.ranAt))
    .limit(limit);
  if (parents.length === 0) return [];
  const runs = await db
    .select({ multiRunId: t.agentRuns.multiRunId, status: t.agentRuns.status })
    .from(t.agentRuns)
    .where(
      inArray(
        t.agentRuns.multiRunId,
        parents.map((p) => p.id),
      ),
    );
  return parents.map((p) => ({
    id: p.id,
    pr_id: p.prId,
    pr_number: p.prNumber,
    pr_title: p.prTitle,
    repo_full_name: p.repoFullName,
    ran_at: p.ranAt,
    statuses: runs.filter((r) => r.multiRunId === p.id).map((r) => normalizeStatus(r.status)),
  }));
}

/** One multi-agent run with its agent runs (creation order), their reviews and findings. Workspace-scoped. */
export async function getMultiRunAggregate(
  db: Db,
  workspaceId: string,
  multiRunId: string,
): Promise<MultiRunAggregate | undefined> {
  const [parent] = await db
    .select({
      id: t.multiAgentRuns.id,
      prId: t.multiAgentRuns.prId,
      ranAt: t.multiAgentRuns.ranAt,
      prNumber: t.pullRequests.number,
      prTitle: t.pullRequests.title,
      repoId: t.repos.id,
      repoFullName: t.repos.fullName,
    })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
    .where(and(eq(t.multiAgentRuns.id, multiRunId), eq(t.multiAgentRuns.workspaceId, workspaceId)));
  if (!parent) return undefined;

  const runRows = await db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(and(eq(t.agentRuns.multiRunId, multiRunId), eq(t.agentRuns.workspaceId, workspaceId)))
    .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id));
  const runIds = runRows.map((r) => r.run.id);

  const reviews = runIds.length
    ? await db.select().from(t.reviews).where(inArray(t.reviews.runId, runIds))
    : [];
  const findingRows = reviews.length
    ? await db
        .select()
        .from(t.findings)
        .where(
          inArray(
            t.findings.reviewId,
            reviews.map((r) => r.id),
          ),
        )
    : [];

  const runOfReview = new Map(reviews.map((r) => [r.id, r.runId] as const));
  const reviewOfRun = new Map(reviews.map((r) => [r.runId, r] as const));
  const findingsByRun = new Map<string, GroupFinding[]>();
  const columnFindings = new Map<string, AgentColumnFinding[]>();
  for (const f of findingRows) {
    const runId = runOfReview.get(f.reviewId);
    if (!runId) continue;
    const severity = f.severity as Severity;
    pushTo(findingsByRun, runId, {
      id: f.id,
      run_id: runId,
      severity,
      category: f.category,
      title: f.title,
      file: f.file,
      start_line: f.startLine,
      end_line: f.endLine,
    });
    pushTo(columnFindings, runId, {
      id: f.id,
      severity,
      category: f.category,
      title: f.title,
      file: f.file,
      start_line: f.startLine,
      kind: f.kind,
    });
  }

  const runs: RunFact[] = runRows.map(({ run, agentName }) => {
    const review = reviewOfRun.get(run.id);
    return {
      run_id: run.id,
      // A deleted agent leaves agent_id null: fall back to the run id so every column stays distinct.
      agent_id: run.agentId ?? run.id,
      agent_name: agentName ?? 'Deleted agent',
      provider: run.provider,
      model: run.model,
      status: run.status,
      error: run.error,
      ran_at: run.ranAt ? run.ranAt.toISOString() : null,
      duration_ms: run.durationMs,
      tokens_in: run.tokensIn,
      tokens_out: run.tokensOut,
      cost_usd: run.costUsd,
      verdict: review?.verdict ?? null,
      score: run.score,
      summary: review?.summary ?? null,
      findings: columnFindings.get(run.id) ?? [],
    };
  });

  return {
    id: parent.id,
    pr_id: parent.prId,
    pr_number: parent.prNumber,
    pr_title: parent.prTitle,
    repo_id: parent.repoId,
    repo_full_name: parent.repoFullName,
    ran_at: parent.ranAt,
    runs,
    findings: runIds.flatMap((id) => findingsByRun.get(id) ?? []),
  };
}

/** An agent's most recent completed runs (newest first), the basis of its estimate. */
export async function recentDoneRuns(
  db: Db,
  workspaceId: string,
  agentId: string,
  limit: number,
): Promise<DoneRunSample[]> {
  const rows = await db
    .select({ durationMs: t.agentRuns.durationMs, costUsd: t.agentRuns.costUsd })
    .from(t.agentRuns)
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.agentId, agentId),
        eq(t.agentRuns.status, 'done'),
      ),
    )
    .orderBy(desc(t.agentRuns.ranAt))
    .limit(limit);
  return rows.map((r) => ({ duration_ms: r.durationMs, cost_usd: r.costUsd }));
}
