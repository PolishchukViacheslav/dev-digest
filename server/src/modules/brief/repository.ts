import { and, desc, eq } from 'drizzle-orm';
import type { PrBriefRecord } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  BriefLatestReview,
  BriefPrFile,
  BriefPull,
  BriefPullSnapshot,
  BriefStore,
} from './ports.js';
import { toBriefPrFile, toBriefPull, toBriefRecord, toLatestReview } from './mapper.js';

/**
 * Drizzle implementation of the brief store. Returns domain/contract types only (R4).
 * `pr_brief` and `pr_files` carry no workspace_id, so every workspace-scoped read
 * joins through `pull_requests`.
 */
export class DrizzleBriefStore implements BriefStore {
  constructor(private readonly db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined> {
    const [row] = await this.db
      .select({ pull: t.pullRequests, owner: t.repos.owner, name: t.repos.name })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row && toBriefPull(row.pull, row);
  }

  async getPrFiles(prId: string): Promise<BriefPrFile[]> {
    const rows = await this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return rows.map(toBriefPrFile);
  }

  async refreshPull(prId: string, s: BriefPullSnapshot): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
      if (s.files.length > 0) {
        await tx.insert(t.prFiles).values(
          s.files.map((f) => ({
            prId,
            path: f.path,
            additions: f.additions,
            deletions: f.deletions,
            patch: f.patch,
          })),
        );
      }
      await tx
        .update(t.pullRequests)
        .set({
          title: s.title,
          body: s.body,
          headSha: s.headSha,
          additions: s.additions,
          deletions: s.deletions,
          filesCount: s.filesCount,
        })
        .where(eq(t.pullRequests.id, prId));
    });
  }

  async getBrief(workspaceId: string, prId: string): Promise<PrBriefRecord | null> {
    const [row] = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prBrief.prId))
      .where(and(eq(t.prBrief.prId, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    return row ? toBriefRecord(row.json) : null;
  }

  async saveBrief(prId: string, record: PrBriefRecord): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: record })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: record } });
  }

  async getLatestReview(workspaceId: string, prId: string): Promise<BriefLatestReview | null> {
    const [row] = await this.db
      .select()
      .from(t.reviews)
      .where(
        and(eq(t.reviews.workspaceId, workspaceId), eq(t.reviews.prId, prId), eq(t.reviews.kind, 'review')),
      )
      .orderBy(desc(t.reviews.createdAt))
      .limit(1);
    return row ? toLatestReview(row) : null;
  }
}
