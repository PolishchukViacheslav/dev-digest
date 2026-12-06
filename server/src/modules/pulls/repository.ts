import { and, eq } from 'drizzle-orm';
import type { PrMeta } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PullLookupStore, PullRepo, StoredPull } from './ports.js';

type PullRow = typeof t.pullRequests.$inferSelect;

function toStoredPull(row: PullRow): StoredPull {
  return { pr: toPrMeta(row), lastReviewedSha: row.lastReviewedSha, updatedAt: row.updatedAt };
}

function toPrMeta(row: PullRow): PrMeta {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    author: row.author,
    branch: row.branch,
    base: row.base,
    head_sha: row.headSha,
    additions: row.additions,
    deletions: row.deletions,
    files_count: row.filesCount,
    status: row.status as PrMeta['status'],
    opened_at: row.openedAt?.toISOString() ?? null,
    updated_at: row.updatedAt?.toISOString() ?? null,
  };
}

export class DrizzlePullLookupStore implements PullLookupStore {
  constructor(private readonly db: Db) {}

  async findRepo(workspaceId: string, repoId: string): Promise<PullRepo | null> {
    const [repo] = await this.db
      .select({ id: t.repos.id, owner: t.repos.owner, name: t.repos.name, fullName: t.repos.fullName })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return repo ?? null;
  }

  async findByNumber(workspaceId: string, repoId: string, number: number): Promise<StoredPull | null> {
    const [row] = await this.db
      .select()
      .from(t.pullRequests)
      .where(
        and(
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.pullRequests.repoId, repoId),
          eq(t.pullRequests.number, number),
        ),
      );
    return row ? toStoredPull(row) : null;
  }

  async upsert(workspaceId: string, repoId: string, pr: PrMeta): Promise<StoredPull> {
    const [row] = await this.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: pr.number,
        title: pr.title,
        author: pr.author,
        branch: pr.branch,
        base: pr.base,
        headSha: pr.head_sha,
        additions: pr.additions,
        deletions: pr.deletions,
        filesCount: pr.files_count,
        status: pr.status,
        openedAt: pr.opened_at ? new Date(pr.opened_at) : null,
        updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
      })
      .onConflictDoUpdate({
        target: [t.pullRequests.repoId, t.pullRequests.number],
        set: {
          title: pr.title,
          headSha: pr.head_sha,
          status: pr.status,
          updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
        },
      })
      .returning();
    return toStoredPull(row!);
  }
}
