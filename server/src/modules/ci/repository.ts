import { and, desc, eq, gte, inArray, or, type SQL } from 'drizzle-orm';
import type { CiInstallation, CiMemoryEntry, CiRun } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { AppError } from '../../platform/errors.js';
import { MEMORY_LINES_MAX, RUNS_LIST_MAX } from './constants.js';
import type { IngestRecord } from './domain/ingest-record.js';
import { toCiInstallation, toCiMemoryEntry, toCiRun, type LastRunRow } from './mapper.js';
import type {
  CiInstallationWrite,
  CiRepoInstallation,
  CiRepoRef,
  CiRunsFilter,
  CiStore,
} from './ports.js';

/** Thrown inside the ingest transaction to roll it back when the GitHub run is already stored. */
class DuplicateRun extends Error {}

const DAY_MS = 86_400_000;

/**
 * Drizzle implementation of the CiStore port. Every query is scoped by workspace; rows are mapped to
 * the shared contracts (never returned raw).
 */
export class CiRepository implements CiStore {
  constructor(private readonly db: Db) {}

  async findRepoByFullName(workspaceId: string, fullName: string): Promise<CiRepoRef | null> {
    const [row] = await this.db
      .select({ id: t.repos.id, fullName: t.repos.fullName, defaultBranch: t.repos.defaultBranch })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)))
      .limit(1);
    return row ?? null;
  }

  async memoryForExport(workspaceId: string, repoId: string): Promise<CiMemoryEntry[]> {
    const rows = await this.db
      .select({
        id: t.memory.id,
        scope: t.memory.scope,
        kind: t.memory.kind,
        content: t.memory.content,
        confidence: t.memory.confidence,
        sources: t.memory.sources,
        updatedAt: t.memory.updatedAt,
      })
      .from(t.memory)
      .where(
        and(
          eq(t.memory.workspaceId, workspaceId),
          // archived entries never reach a prompt, so they are never published either
          eq(t.memory.state, 'active'),
          or(and(eq(t.memory.scope, 'repo'), eq(t.memory.repoId, repoId)), eq(t.memory.scope, 'global')),
        ),
      )
      .orderBy(desc(t.memory.updatedAt))
      .limit(MEMORY_LINES_MAX);
    return rows.flatMap((row) => {
      const entry = toCiMemoryEntry(row);
      return entry ? [entry] : [];
    });
  }

  async installationForRepo(workspaceId: string, repo: string): Promise<CiRepoInstallation | null> {
    const [found] = await this.installationsWhere(
      and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.repo, repo))!,
    );
    return found ?? null;
  }

  async listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    const rows = await this.installationsWhere(
      and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.agentId, agentId))!,
    );
    return rows.map((r) => r.installation);
  }

  async listAllInstallations(workspaceId: string): Promise<CiRepoInstallation[]> {
    return this.installationsWhere(eq(t.ciInstallations.workspaceId, workspaceId));
  }

  async upsertInstallation(workspaceId: string, w: CiInstallationWrite): Promise<CiInstallation> {
    const fields = {
      targetType: w.target_type,
      status: w.status,
      manifestPath: w.manifest_path,
      manifestVersion: w.manifest_version,
      ciFileVersion: w.ci_file_version,
      setupPrUrl: w.setup_pr_url,
      setupPrNumber: w.setup_pr_number,
    };
    const written = await this.db
      .insert(t.ciInstallations)
      .values({ workspaceId, agentId: w.agent_id, repo: w.repo, ...fields })
      .onConflictDoUpdate({
        target: [t.ciInstallations.workspaceId, t.ciInstallations.repo],
        set: { ...fields, updatedAt: new Date() },
        // one agent per repository: only the agent that already serves the repo may update it
        setWhere: eq(t.ciInstallations.agentId, w.agent_id),
      })
      .returning({ id: t.ciInstallations.id });
    if (written.length === 0) {
      throw new AppError('ci_repo_taken', `${w.repo} already has a DevDigest CI installation of another agent`, 409);
    }
    const found = await this.installationForRepo(workspaceId, w.repo);
    if (!found) throw new AppError('internal', 'CI installation vanished after it was written', 500);
    return found.installation;
  }

  async updateInstallationStatus(
    workspaceId: string,
    installationId: string,
    status: CiInstallation['status'],
  ): Promise<void> {
    await this.db
      .update(t.ciInstallations)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(t.ciInstallations.id, installationId), eq(t.ciInstallations.workspaceId, workspaceId)));
  }

  async knownRunIds(workspaceId: string): Promise<Set<number>> {
    const rows = await this.db
      .select({ githubRunId: t.ciRuns.githubRunId })
      .from(t.ciRuns)
      .where(eq(t.ciRuns.workspaceId, workspaceId));
    return new Set(rows.map((r) => r.githubRunId));
  }

  async ingestRun(
    workspaceId: string,
    input: { agentId: string; installationId: string; record: IngestRecord },
  ): Promise<'inserted' | 'duplicate'> {
    const { agentRun, runTrace, ciRun } = input.record;
    try {
      await this.db.transaction(async (tx) => {
        const [run] = await tx
          .insert(t.agentRuns)
          .values({
            workspaceId,
            agentId: input.agentId,
            source: 'ci',
            status: agentRun.status,
            ranAt: agentRun.ranAt,
            provider: agentRun.provider,
            model: agentRun.model,
            durationMs: agentRun.durationMs,
            tokensIn: agentRun.tokensIn,
            tokensOut: agentRun.tokensOut,
            costUsd: agentRun.costUsd,
            costSource: agentRun.costSource,
            findingsCount: agentRun.findingsCount,
            blockers: agentRun.blockers,
            grounding: agentRun.grounding,
            error: agentRun.error,
          })
          .returning({ id: t.agentRuns.id });

        await tx.insert(t.runTraces).values({ runId: run!.id, trace: runTrace });

        // The unique (workspace, github_run_id) index makes a concurrent second insert wait, then do nothing.
        const inserted = await tx
          .insert(t.ciRuns)
          .values({
            workspaceId,
            agentRunId: run!.id,
            ciInstallationId: input.installationId,
            githubRunId: ciRun.githubRunId,
            runAttempt: ciRun.runAttempt,
            repo: ciRun.repo,
            prNumber: ciRun.prNumber,
            prTitle: ciRun.prTitle,
            headSha: ciRun.headSha,
            ranAt: ciRun.ranAt,
            status: ciRun.status,
            errorKind: ciRun.errorKind,
            verdict: ciRun.verdict,
            gateTriggered: ciRun.gateTriggered,
            critical: ciRun.critical,
            warning: ciRun.warning,
            suggestion: ciRun.suggestion,
            findings: ciRun.findings,
            githubUrl: ciRun.githubUrl,
            source: 'gha',
          })
          .onConflictDoNothing({ target: [t.ciRuns.workspaceId, t.ciRuns.githubRunId] })
          .returning({ id: t.ciRuns.id });

        // already ingested: roll back the agent run and trace written above
        if (inserted.length === 0) throw new DuplicateRun();
      });
      return 'inserted';
    } catch (err) {
      if (err instanceof DuplicateRun) return 'duplicate';
      throw err;
    }
  }

  async listRuns(workspaceId: string, filter: CiRunsFilter = {}): Promise<CiRun[]> {
    const conditions: SQL[] = [eq(t.ciRuns.workspaceId, workspaceId)];
    if (filter.days) conditions.push(gte(t.ciRuns.ranAt, new Date(Date.now() - filter.days * DAY_MS)));
    if (filter.agentId) conditions.push(eq(t.agentRuns.agentId, filter.agentId));
    if (filter.repo) conditions.push(eq(t.ciRuns.repo, filter.repo));
    if (filter.status) conditions.push(eq(t.ciRuns.status, filter.status));
    if (filter.source) conditions.push(eq(t.ciRuns.source, filter.source));
    const limit = Math.min(Math.max(filter.limit ?? RUNS_LIST_MAX, 1), RUNS_LIST_MAX);

    const rows = await this.db
      .select({
        ci: t.ciRuns,
        agentId: t.agentRuns.agentId,
        agentName: t.agents.name,
        durationMs: t.agentRuns.durationMs,
        costUsd: t.agentRuns.costUsd,
      })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.ciRuns.agentRunId))
      .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
      .where(and(...conditions))
      .orderBy(desc(t.ciRuns.ranAt), desc(t.ciRuns.githubRunId))
      .limit(limit);
    return rows.map(toCiRun);
  }

  /** Installations matching `where`, with their agent's name and version and their latest CI run. */
  private async installationsWhere(where: SQL): Promise<CiRepoInstallation[]> {
    const rows = await this.db
      .select({ inst: t.ciInstallations, agentName: t.agents.name, agentVersion: t.agents.version })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(where)
      .orderBy(t.ciInstallations.installedAt);
    const lastRuns = await this.lastRuns(rows.map((r) => r.inst.id));
    return rows.map((r) => ({
      agentName: r.agentName,
      installation: toCiInstallation(r.inst, {
        agentVersion: r.agentVersion,
        lastRun: lastRuns.get(r.inst.id) ?? null,
      }),
    }));
  }

  /** The newest CI run of each installation (scoped by installation id, not by workspace). */
  private async lastRuns(installationIds: string[]): Promise<Map<string, LastRunRow>> {
    if (installationIds.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([t.ciRuns.ciInstallationId], {
        installationId: t.ciRuns.ciInstallationId,
        status: t.ciRuns.status,
        ranAt: t.ciRuns.ranAt,
      })
      .from(t.ciRuns)
      .where(inArray(t.ciRuns.ciInstallationId, installationIds))
      .orderBy(t.ciRuns.ciInstallationId, desc(t.ciRuns.ranAt));
    const byInstallation = new Map<string, LastRunRow>();
    for (const row of rows) {
      if (row.installationId) byInstallation.set(row.installationId, { status: row.status, ranAt: row.ranAt });
    }
    return byInstallation;
  }
}
