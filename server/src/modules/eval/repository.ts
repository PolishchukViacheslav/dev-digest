// server/src/modules/eval/repository.ts — Drizzle stores (infrastructure ring). Returns contract/port types only (R4).
import { and, asc, count, desc, eq, isNull, lte, ne, sql } from 'drizzle-orm';
import type { EvalCase, EvalCaseResult, EvalCaseSummary, EvalRunSummary, FindingCategory, Severity } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { MAX_CASES_PER_AGENT, RUN_TIMEOUT_MS } from './constants.js';
import { computeMetrics, runCost, runStatus } from './domain/metrics.js';
import { erroredCase } from './domain/matching.js';
import { toOwner } from './domain/owner.js';
import type { CaseCounts } from './domain/types.js';
import { toEvalCase, toEvalCaseSummary, toEvalRunSummary, toStoredCaseRunResult, toStoredEvalRun } from './mapper.js';
import type {
  EvalCasePatchValues,
  EvalCaseStore,
  EvalFinding,
  EvalFindingSource,
  EvalOwnerRef,
  EvalRunFinish,
  EvalRunStore,
  NewEvalCase,
  NewEvalCaseRun,
  NewEvalRun,
  SnapshotCase,
  StoredCaseRunResult,
  StoredEvalRun,
} from './ports.js';
import { EvalExpectation, EvalFrozenInput } from '@devdigest/shared';

const CASE_SOURCE_UQ = 'eval_cases_agent_source_uq';
const RUN_ONE_RUNNING_UQ = 'eval_runs_one_running_uq';

/** True when `err` (or its drizzle `cause`) is a pg unique violation on `constraint`. */
function isUniqueViolation(err: unknown, constraint: string): boolean {
  for (let e: unknown = err, i = 0; e && typeof e === 'object' && i < 4; i++) {
    const o = e as { code?: string; constraint_name?: string; constraint?: string; message?: string; cause?: unknown };
    if (o.code === '23505') {
      const name = o.constraint_name ?? o.constraint;
      return name === undefined ? (o.message ?? '').includes(constraint) : name === constraint;
    }
    e = o.cause;
  }
  return false;
}

export class DrizzleEvalCaseStore implements EvalCaseStore {
  constructor(private readonly db: Db) {}

  /** agent_id / skill_id: the check constraint guarantees the other one is null. */
  private scope(workspaceId: string, ownerRef: EvalOwnerRef) {
    const owner = toOwner(ownerRef);
    return and(
      eq(t.evalCases.workspaceId, workspaceId),
      owner.kind === 'agent' ? eq(t.evalCases.agentId, owner.id) : eq(t.evalCases.skillId, owner.id),
    );
  }

  async countByOwner(workspaceId: string, owner: EvalOwnerRef): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(t.evalCases).where(this.scope(workspaceId, owner));
    return row?.n ?? 0;
  }

  async findIdBySource(workspaceId: string, agentId: string, findingId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(and(this.scope(workspaceId, agentId), eq(t.evalCases.sourceFindingId, findingId)));
    return row?.id ?? null;
  }

  async insert(
    values: NewEvalCase,
    maxCases: number = MAX_CASES_PER_AGENT,
  ): Promise<EvalCase | { conflictCaseId: string } | { limitReached: true }> {
    if (!values.skillId === !values.agentId) throw new Error('an eval case needs exactly one owner (agent or skill)');
    const owner = values.skillId ? toOwner({ kind: 'skill', id: values.skillId }) : toOwner(values.agentId!);
    try {
      // One transaction per owner: the advisory lock serialises count + insert, so concurrent creates cannot overshoot.
      return await this.db.transaction(async (tx) => {
        const lockKey = `eval_cases:${values.workspaceId}:${owner.kind}:${owner.id}`;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 0))`);
        const [counted] = await tx
          .select({ n: count() })
          .from(t.evalCases)
          .where(this.scope(values.workspaceId, owner));
        if ((counted?.n ?? 0) >= maxCases) return { limitReached: true as const };
        const [row] = await tx
          .insert(t.evalCases)
          .values({
            workspaceId: values.workspaceId,
            agentId: owner.kind === 'agent' ? owner.id : null,
            skillId: owner.kind === 'skill' ? owner.id : null,
            name: values.name,
            expectation: values.expectation,
            input: values.input,
            source: values.source,
            sourceFindingId: values.sourceFindingId,
            notes: values.notes,
            createdAt: values.now,
            updatedAt: values.now,
          })
          .returning();
        return toEvalCase(row!);
      });
    } catch (err) {
      // The unique violation aborted the transaction; look the winner up on a fresh connection.
      if (values.sourceFindingId !== null && owner.kind === 'agent' && isUniqueViolation(err, CASE_SOURCE_UQ)) {
        const existing = await this.findIdBySource(values.workspaceId, owner.id, values.sourceFindingId);
        if (existing) return { conflictCaseId: existing };
      }
      throw err;
    }
  }

  async list(workspaceId: string, owner: EvalOwnerRef): Promise<EvalCaseSummary[]> {
    const rows = await this.db
      .select()
      .from(t.evalCases)
      .where(this.scope(workspaceId, owner))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return rows.map(toEvalCaseSummary);
  }

  async get(workspaceId: string, owner: EvalOwnerRef, caseId: string): Promise<EvalCase | null> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(this.scope(workspaceId, owner), eq(t.evalCases.id, caseId)));
    return row ? toEvalCase(row) : null;
  }

  async update(
    workspaceId: string,
    owner: EvalOwnerRef,
    caseId: string,
    patch: EvalCasePatchValues,
    now: Date,
  ): Promise<EvalCase | null> {
    const set: Partial<typeof t.evalCases.$inferInsert> = { updatedAt: now };
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.expectation !== undefined) set.expectation = patch.expectation;
    if (patch.notes !== undefined) set.notes = patch.notes;
    if (patch.input !== undefined) set.input = patch.input;
    const [row] = await this.db
      .update(t.evalCases)
      .set(set)
      .where(and(this.scope(workspaceId, owner), eq(t.evalCases.id, caseId)))
      .returning();
    return row ? toEvalCase(row) : null;
  }

  async remove(workspaceId: string, owner: EvalOwnerRef, caseId: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.evalCases)
      .where(and(this.scope(workspaceId, owner), eq(t.evalCases.id, caseId)))
      .returning({ id: t.evalCases.id });
    return rows.length > 0;
  }

  async snapshot(workspaceId: string, owner: EvalOwnerRef): Promise<SnapshotCase[]> {
    const rows = await this.db
      .select({
        id: t.evalCases.id,
        name: t.evalCases.name,
        expectation: t.evalCases.expectation,
        input: t.evalCases.input,
      })
      .from(t.evalCases)
      .where(this.scope(workspaceId, owner));
    // Byte order, same as the dataset version (SQL collation could differ).
    return rows
      .map((r) => ({
        id: r.id,
        name: r.name,
        expectation: EvalExpectation.parse(r.expectation),
        input: EvalFrozenInput.parse(r.input),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}

export class DrizzleEvalRunStore implements EvalRunStore {
  constructor(private readonly db: Db) {}

  /** Every run the agent executes, whatever its owner (A20: one running run per executing agent). */
  private scope(workspaceId: string, agentId: string) {
    return and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.agentId, agentId));
  }

  /** Runs that belong to the owner: an agent's own runs exclude skill runs (EP-AC43). */
  private ownerScope(workspaceId: string, ownerRef: EvalOwnerRef) {
    const owner = toOwner(ownerRef);
    return owner.kind === 'agent'
      ? and(this.scope(workspaceId, owner.id), isNull(t.evalRuns.skillId))
      : and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.skillId, owner.id));
  }

  private suiteScope(workspaceId: string, owner: EvalOwnerRef) {
    return and(this.ownerScope(workspaceId, owner), eq(t.evalRuns.kind, 'suite'));
  }

  async insertRunning(values: NewEvalRun): Promise<EvalRunSummary | null> {
    try {
      const [row] = await this.db
        .insert(t.evalRuns)
        .values({
          workspaceId: values.workspaceId,
          agentId: values.agentId,
          agentName: values.agentName,
          skillId: values.skillId ?? null,
          kind: 'suite',
          status: 'running',
          startedAt: values.startedAt,
          progressDone: 0,
          progressTotal: values.cases.length,
          agentVersion: values.config.agent_version,
          provider: values.config.provider,
          model: values.config.model,
          datasetVersion: values.datasetVersion,
          config: values.config,
          cases: values.cases,
        })
        .returning();
      return toEvalRunSummary(row!);
    } catch (err) {
      if (isUniqueViolation(err, RUN_ONE_RUNNING_UQ)) return null;
      throw err;
    }
  }

  async insertCaseRun(values: NewEvalCaseRun): Promise<EvalRunSummary> {
    const { finish } = values;
    const [row] = await this.db
      .insert(t.evalRuns)
      .values({
        workspaceId: values.workspaceId,
        agentId: values.agentId,
        agentName: values.agentName,
        skillId: values.skillId ?? null,
        kind: 'case',
        status: finish.status,
        error: finish.error,
        startedAt: values.startedAt,
        finishedAt: finish.finishedAt,
        progressDone: 1,
        progressTotal: values.cases.length,
        agentVersion: values.config.agent_version,
        provider: values.config.provider,
        model: values.config.model,
        datasetVersion: values.datasetVersion,
        config: values.config,
        cases: values.cases,
        results: [values.result],
        metrics: finish.metrics,
        costUsd: finish.costUsd,
        tokensIn: finish.tokensIn,
        tokensOut: finish.tokensOut,
        durationMs: finish.durationMs,
      })
      .returning();
    return toEvalRunSummary(row!);
  }

  async hasRunning(workspaceId: string, agentId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(and(this.scope(workspaceId, agentId), eq(t.evalRuns.status, 'running')))
      .limit(1);
    return row !== undefined;
  }

  async appendResult(runId: string, result: EvalCaseResult): Promise<void> {
    // ::text::jsonb: a bare ::jsonb parameter is JSON-encoded a second time by postgres-js.
    await this.db
      .update(t.evalRuns)
      .set({
        results: sql`${t.evalRuns.results} || ${JSON.stringify([result])}::text::jsonb`,
        progressDone: sql`${t.evalRuns.progressDone} + 1`,
      })
      .where(eq(t.evalRuns.id, runId));
  }

  async finish(runId: string, values: EvalRunFinish): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({
        status: values.status,
        error: values.error,
        finishedAt: values.finishedAt,
        metrics: values.metrics,
        costUsd: values.costUsd,
        tokensIn: values.tokensIn,
        tokensOut: values.tokensOut,
        durationMs: values.durationMs,
      })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }

  async finishStale(workspaceId: string, ownerRef: EvalOwnerRef, olderThan: Date): Promise<void> {
    const owner = toOwner(ownerRef);
    // An agent reconciles every run it executes (skill runs too); a skill reconciles its own.
    const scope =
      owner.kind === 'agent' ? this.scope(workspaceId, owner.id) : this.ownerScope(workspaceId, owner);
    const rows = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(scope, eq(t.evalRuns.status, 'running'), lte(t.evalRuns.startedAt, olderThan)));
    for (const row of rows) {
      const { finish, results } = finalizeStaleRun(toStoredEvalRun(row));
      // status guard: a live executor finishing the same run at the same moment wins, not both.
      await this.db
        .update(t.evalRuns)
        .set({
          status: finish.status,
          error: finish.error,
          finishedAt: finish.finishedAt,
          metrics: finish.metrics,
          costUsd: finish.costUsd,
          tokensIn: finish.tokensIn,
          tokensOut: finish.tokensOut,
          durationMs: finish.durationMs,
          results,
          progressDone: results.length,
        })
        .where(and(eq(t.evalRuns.id, row.id), eq(t.evalRuns.status, 'running')));
    }
  }

  async list(workspaceId: string, owner: EvalOwnerRef, limit: number): Promise<EvalRunSummary[]> {
    const rows = await this.db
      .select()
      .from(t.evalRuns)
      .where(this.suiteScope(workspaceId, owner))
      .orderBy(desc(t.evalRuns.startedAt), desc(t.evalRuns.id))
      .limit(limit);
    return rows.map(toEvalRunSummary);
  }

  async get(workspaceId: string, owner: EvalOwnerRef, runId: string): Promise<StoredEvalRun | null> {
    const [row] = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(this.ownerScope(workspaceId, owner), eq(t.evalRuns.id, runId)));
    return row ? toStoredEvalRun(row) : null;
  }

  async latestFinished(workspaceId: string, owner: EvalOwnerRef): Promise<StoredEvalRun | null> {
    const [row] = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(this.suiteScope(workspaceId, owner), ne(t.evalRuns.status, 'running')))
      .orderBy(desc(t.evalRuns.startedAt), desc(t.evalRuns.id))
      .limit(1);
    return row ? toStoredEvalRun(row) : null;
  }

  async latestCaseRuns(workspaceId: string, owner: EvalOwnerRef, limit: number): Promise<StoredCaseRunResult[]> {
    const rows = await this.db
      .select({
        id: t.evalRuns.id,
        startedAt: t.evalRuns.startedAt,
        finishedAt: t.evalRuns.finishedAt,
        results: t.evalRuns.results,
      })
      .from(t.evalRuns)
      .where(and(this.ownerScope(workspaceId, owner), eq(t.evalRuns.kind, 'case'), ne(t.evalRuns.status, 'running')))
      .orderBy(desc(t.evalRuns.startedAt), desc(t.evalRuns.id))
      .limit(limit);
    return rows.flatMap((r) => {
      const stored = toStoredCaseRunResult(r);
      return stored ? [stored] : [];
    });
  }

  async recent(workspaceId: string, limit: number): Promise<EvalRunSummary[]> {
    const rows = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), isNull(t.evalRuns.skillId), eq(t.evalRuns.kind, 'suite')))
      .orderBy(desc(t.evalRuns.startedAt), desc(t.evalRuns.id))
      .limit(limit);
    return rows.map(toEvalRunSummary);
  }
}

export class DrizzleEvalFindingSource implements EvalFindingSource {
  constructor(private readonly db: Db) {}

  async get(workspaceId: string, findingId: string): Promise<EvalFinding | null> {
    const [r] = await this.db
      .select({
        f: t.findings,
        reviewId: t.reviews.id,
        agentId: t.reviews.agentId,
        pr: t.pullRequests,
        repo: t.repos,
      })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
      .innerJoin(t.pullRequests, eq(t.reviews.prId, t.pullRequests.id))
      .innerJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .where(and(eq(t.findings.id, findingId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!r) return null;
    return {
      id: r.f.id,
      file: r.f.file,
      startLine: r.f.startLine,
      endLine: r.f.endLine,
      severity: r.f.severity as Severity,
      category: r.f.category as FindingCategory,
      title: r.f.title,
      decision: r.f.acceptedAt ? 'accepted' : r.f.dismissedAt ? 'dismissed' : null,
      reviewId: r.reviewId,
      agentId: r.agentId,
      pr: {
        id: r.pr.id,
        number: r.pr.number,
        title: r.pr.title,
        body: r.pr.body,
        base: r.pr.base,
        headSha: r.pr.headSha,
      },
      repo: { id: r.repo.id, owner: r.repo.owner, name: r.repo.name },
    };
  }
}

/**
 * Final state of a run that outlived RUN_TIMEOUT_MS (EP-AC26): snapshot cases without a result become
 * `run_timeout`, metrics come from the stored results. Counts are rebuilt from the capped stored findings
 * (matching findings are stored first, so `matched` is exact).
 */
export function finalizeStaleRun(stored: StoredEvalRun): { finish: EvalRunFinish; results: EvalCaseResult[] } {
  const done = new Set(stored.results.map((r) => r.case_id));
  const missing = stored.cases
    .filter((c) => !done.has(c.id))
    .map((c) => ({ ...erroredCase(c, 'run_timeout', 0), findings: [] }));
  const results: EvalCaseResult[] = [...stored.results, ...missing];
  const counts: CaseCounts[] = results.map((r) => ({
    type: r.expectation.type,
    status: r.status,
    matched: r.findings.filter((f) => f.matches).length,
    kept: r.findings.length,
    dropped: r.dropped.length,
  }));
  const status = runStatus(counts);
  const startedAt = new Date(stored.summary.started_at);
  return {
    results,
    finish: {
      status,
      error: status === 'failed' ? 'run timed out' : null,
      finishedAt: new Date(startedAt.getTime() + RUN_TIMEOUT_MS),
      metrics: status === 'failed' ? null : computeMetrics(counts),
      costUsd: runCost(results),
      tokensIn: results.reduce((n, r) => n + r.tokens_in, 0),
      tokensOut: results.reduce((n, r) => n + r.tokens_out, 0),
      durationMs: RUN_TIMEOUT_MS,
    },
  };
}
