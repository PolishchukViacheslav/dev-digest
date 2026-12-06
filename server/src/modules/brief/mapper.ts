import { PrBriefRecord } from '@devdigest/shared';
import type * as t from '../../db/schema.js';
import type { BriefLatestReview, BriefPrFile, BriefPull } from './ports.js';

type PullRow = typeof t.pullRequests.$inferSelect;
type RepoRow = typeof t.repos.$inferSelect;
type PrFileRow = typeof t.prFiles.$inferSelect;
type ReviewRow = typeof t.reviews.$inferSelect;

export function toBriefPull(pull: PullRow, repo: Pick<RepoRow, 'owner' | 'name'>): BriefPull {
  return {
    id: pull.id,
    workspaceId: pull.workspaceId,
    repoId: pull.repoId,
    repo: { owner: repo.owner, name: repo.name },
    number: pull.number,
    title: pull.title,
    body: pull.body,
    base: pull.base,
    branch: pull.branch,
    headSha: pull.headSha,
    filesCount: pull.filesCount,
  };
}

export function toBriefPrFile(row: Pick<PrFileRow, 'path' | 'additions' | 'deletions' | 'patch'>): BriefPrFile {
  return { path: row.path, additions: row.additions, deletions: row.deletions, patch: row.patch };
}

/**
 * Stored jsonb → record. A row written in an older shape (or not an object at all)
 * fails the contract and maps to null, which the client shows as the empty state.
 */
export function toBriefRecord(json: unknown): PrBriefRecord | null {
  const parsed = PrBriefRecord.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function toLatestReview(row: Pick<ReviewRow, 'id' | 'agentId' | 'verdict' | 'model' | 'createdAt'>): BriefLatestReview {
  return {
    id: row.id,
    agentId: row.agentId,
    verdict: row.verdict,
    model: row.model,
    createdAt: row.createdAt.toISOString(),
  };
}
