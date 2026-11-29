import type * as t from '../../db/schema.js';
import type { FindingRow, PullRow } from '../../db/rows.js';
import type { SmartDiffSource } from './domain.js';
import type { SmartDiffStore } from './ports.js';

/**
 * The reads this module needs from the shared review store (`container.reviewRepo`),
 * the same queries `GET /pulls/:id/reviews` and the review runner use. Declared
 * structurally so this module doesn't import the reviews module's internals (R8).
 */
export interface PullReviewReads {
  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
  getPrFiles(prId: string): Promise<(typeof t.prFiles.$inferSelect)[]>;
  reviewsForPull(
    prId: string,
  ): Promise<{ review: typeof t.reviews.$inferSelect; findings: FindingRow[] }[]>;
}

/** SmartDiffStore over the stored PR files and reviews. Rows never leave this file (R4). */
export class ReviewRepoSmartDiffStore implements SmartDiffStore {
  constructor(private readonly reads: PullReviewReads) {}

  async loadPull(workspaceId: string, prId: string): Promise<SmartDiffSource | null> {
    // The workspace check comes first: the file and review reads are keyed by PR only.
    const pull = await this.reads.getPull(workspaceId, prId);
    if (!pull) return null;
    const [files, reviews] = await Promise.all([
      this.reads.getPrFiles(pull.id),
      this.reads.reviewsForPull(pull.id),
    ]);
    return {
      files: files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions })),
      reviews: reviews
        .filter(({ review }) => review.kind === 'review')
        .map(({ review, findings }) => ({
          agentId: review.agentId,
          createdAt: review.createdAt,
          findings: findings.map((f) => ({ file: f.file, startLine: f.startLine })),
        })),
    };
  }
}
