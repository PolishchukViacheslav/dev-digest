import { and, eq, sql, gte, desc } from 'drizzle-orm';
import { CiInstallation } from '@devdigest/shared';
import { ciInstallations, ciRuns } from '../../db/schema/ci.js';
import { agentRuns, runTraces } from '../../db/schema/runs.js';
import { agents } from '../../db/schema/agents.js';
import { repos } from '../../db/schema/repos.js';
import type { CiStore, CiRepoRef } from './ports.js';
import { toCiInstallation, toCiRun } from './mapper.js';

export interface CiRepositoryDeps {
  db: any; // Drizzle database instance
  memoryRepo: any; // Memory repository for export
}

/**
 * CI repository — implements the CiStore port.
 * Handles all database operations for CI installations, runs, and queries.
 */
export class CiRepository implements CiStore {
  constructor(private deps: CiRepositoryDeps) {}

  async findRepoByFullName(workspaceId: string, fullName: string): Promise<CiRepoRef | null> {
    const result = await this.deps.db
      .select({
        id: repos.id,
        fullName: repos.fullName,
        defaultBranch: repos.defaultBranch,
      })
      .from(repos)
      .where(and(eq(repos.workspaceId, workspaceId as any), eq(repos.fullName, fullName)))
      .limit(1);

    if (result.length === 0) return null;

    return {
      id: result[0].id,
      fullName: result[0].fullName,
      defaultBranch: result[0].defaultBranch,
    };
  }

  async memoryForExport(workspaceId: string, repoId: string): Promise<any[]> {
    // Delegate to memory module to get entries for this repo
    // Returns repo-scoped and global entries, excluding team-scoped
    const entries = await this.deps.memoryRepo.getForExport(workspaceId, repoId);
    return entries || [];
  }

  async getInstallation(workspaceId: string, agentId: string, repo: string): Promise<CiInstallation | null> {
    const result = await this.deps.db
      .select()
      .from(ciInstallations)
      .where(
        and(
          eq(ciInstallations.workspaceId, workspaceId as any),
          eq(ciInstallations.agentId, agentId as any),
          eq(ciInstallations.repo, repo),
        ),
      )
      .limit(1);

    if (result.length === 0) return null;

    return toCiInstallation(result[0]);
  }

  async listInstallations(workspaceId: string, agentId: string = ''): Promise<CiInstallation[]> {
    let query = this.deps.db
      .select()
      .from(ciInstallations)
      .where(eq(ciInstallations.workspaceId, workspaceId as any));

    if (agentId) {
      query = query.where(and(eq(ciInstallations.workspaceId, workspaceId as any), eq(ciInstallations.agentId, agentId as any)));
    }

    const results = await query;
    return results.map(toCiInstallation);
  }

  async upsertInstallation(
    workspaceId: string,
    installation: Omit<CiInstallation, 'id' | 'installed_at' | 'update_available' | 'runs_ingested' | 'last_run'>,
  ): Promise<CiInstallation> {
    const existing = await this.getInstallation(workspaceId, installation.agent_id, installation.repo);

    if (existing) {
      // Update
      await this.deps.db
        .update(ciInstallations)
        .set({
          targetType: installation.target_type,
          status: installation.status,
          manifestPath: installation.manifest_path,
          manifestVersion: installation.manifest_version,
          ciFileVersion: installation.ci_file_version,
          setupPrUrl: installation.setup_pr_url,
          setupPrNumber: installation.setup_pr_number,
          updatedAt: new Date(),
        })
        .where(eq(ciInstallations.id, existing.id as any));

      return (await this.getInstallation(workspaceId, installation.agent_id, installation.repo)) as CiInstallation;
    } else {
      // Insert
      const result = await this.deps.db
        .insert(ciInstallations)
        .values({
          workspaceId: workspaceId as any,
          agentId: installation.agent_id as any,
          repo: installation.repo,
          targetType: installation.target_type,
          status: installation.status,
          manifestPath: installation.manifest_path,
          manifestVersion: installation.manifest_version,
          ciFileVersion: installation.ci_file_version,
          setupPrUrl: installation.setup_pr_url,
          setupPrNumber: installation.setup_pr_number,
        })
        .returning();

      return toCiInstallation(result[0]);
    }
  }

  async updateInstallationStatus(
    workspaceId: string,
    installationId: string,
    status: 'pr_open' | 'active' | 'pr_closed' | 'manual',
  ): Promise<void> {
    await this.deps.db
      .update(ciInstallations)
      .set({ status })
      .where(and(eq(ciInstallations.id, installationId as any), eq(ciInstallations.workspaceId, workspaceId as any)));
  }

  async knownRunIds(workspaceId: string): Promise<Set<number>> {
    const results = await this.deps.db
      .select({ githubRunId: ciRuns.githubRunId })
      .from(ciRuns)
      .where(eq(ciRuns.workspaceId, workspaceId as any));

    return new Set(results.map((r: any) => r.githubRunId as number));
  }

  async ingestRun(
    workspaceId: string,
    agentId: string,
    record: {
      agentRunInsert: {
        source: 'ci';
        status: 'done' | 'failed';
        ranAt: Date;
        error: string | null;
      };
      runTrace: any;
      ciRunInsert: {
        prTitle: string;
        githubUrl: string;
        source: 'gha';
        verdict: string | null;
        errorKind: string | null;
        gateTriggered: boolean | null;
        critical: number;
        warning: number;
        suggestion: number;
        findings: unknown[];
      };
      githubRunId: number;
      runAttempt: number;
      repo: string;
      headSha: string;
    },
  ): Promise<'inserted' | 'duplicate'> {
    return this.deps.db.transaction(async (tx: any) => {
      // Insert agent run
      const agentRunResult = await tx
        .insert(agentRuns)
        .values({
          workspaceId: workspaceId as any,
          agentId: agentId as any,
          source: 'ci',
          status: record.agentRunInsert.status,
          ranAt: record.agentRunInsert.ranAt,
          error: record.agentRunInsert.error,
          costUsd: null,
        })
        .returning({ id: agentRuns.id });

      if (agentRunResult.length === 0) {
        await tx.rollback();
        return 'duplicate';
      }

      const agentRunId = agentRunResult[0].id;

      // Insert run trace
      await tx.insert(runTraces).values({
        runId: agentRunId,
        trace: record.runTrace,
      });

      // Insert CI run with idempotent check
      const ciRunResult = await tx
        .insert(ciRuns)
        .values({
          workspaceId: workspaceId as any,
          agentRunId: agentRunId,
          githubRunId: record.githubRunId,
          runAttempt: record.runAttempt,
          repo: record.repo,
          headSha: record.headSha,
          prTitle: record.ciRunInsert.prTitle,
          verdict: record.ciRunInsert.verdict,
          errorKind: record.ciRunInsert.errorKind,
          gateTriggered: record.ciRunInsert.gateTriggered,
          critical: record.ciRunInsert.critical,
          warning: record.ciRunInsert.warning,
          suggestion: record.ciRunInsert.suggestion,
          findings: record.ciRunInsert.findings,
        })
        .onConflictDoNothing({
          target: [ciRuns.workspaceId, ciRuns.githubRunId],
        })
        .returning();

      if (ciRunResult.length === 0) {
        // Conflict detected — this run already exists
        await tx.rollback();
        return 'duplicate';
      }

      return 'inserted';
    });
  }

  async listRuns(
    workspaceId: string,
    filter?: {
      days?: 7 | 30 | 90;
      agentId?: string;
      repo?: string;
      status?: string;
      source?: string;
      limit?: number;
    },
  ): Promise<
    Array<
      any & {
        agent_name: string | null;
      }
    >
  > {
    let query = this.deps.db
      .select({
        ciRun: ciRuns,
      })
      .from(ciRuns)
      .where(eq(ciRuns.workspaceId, workspaceId as any));

    // Apply filters
    if (filter?.days) {
      const since = new Date();
      since.setDate(since.getDate() - filter.days);
      query = query.where(gte(ciRuns.ranAt, since));
    }

    if (filter?.repo) {
      query = query.where(eq(ciRuns.repo, filter.repo));
    }

    // Order by ran_at descending (newest first)
    query = query.orderBy(desc(ciRuns.ranAt)).limit(filter?.limit || 200);

    const results = await query;
    return results.map(({ ciRun }: any) => ({
      ...toCiRun(ciRun),
      agent_name: null, // Will be populated from agentRuns table later
    }));
  }

  async lastRunForInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<{ status: string; ran_at: string } | null> {
    const result = await this.deps.db
      .select({
        status: ciRuns.verdict,
        ranAt: ciRuns.ranAt,
      })
      .from(ciRuns)
      .where(eq(ciRuns.workspaceId, workspaceId as any))
      .orderBy(desc(ciRuns.ranAt))
      .limit(1);

    if (result.length === 0) return null;

    return {
      status: result[0].status || 'unknown',
      ran_at: result[0].ranAt?.toISOString() || new Date().toISOString(),
    };
  }
}
