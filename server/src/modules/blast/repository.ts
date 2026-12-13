import type * as t from '../../db/schema.js';
import type { PullRow } from '../../db/rows.js';
import type { BlastPull, BlastPullStore, HistoryPull, HistoryPullStore } from './ports.js';

/**
 * The reads this module needs from the shared review store (`container.reviewRepo`).
 * Declared structurally so this module doesn't import the reviews module's
 * internals (R8).
 */
export interface PullFileReads {
  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
  getPrFiles(prId: string): Promise<(typeof t.prFiles.$inferSelect)[]>;
  getRepo(repoId: string): Promise<(typeof t.repos.$inferSelect) | undefined>;
}

/** BlastPullStore over the stored PR files. Rows never leave this file (R4). */
export class ReviewRepoBlastStore implements BlastPullStore, HistoryPullStore {
  constructor(private readonly reads: PullFileReads) {}

  async loadPull(workspaceId: string, prId: string): Promise<BlastPull | null> {
    // The workspace check comes first: the file read is keyed by PR only.
    const pull = await this.reads.getPull(workspaceId, prId);
    if (!pull) return null;
    const files = await this.reads.getPrFiles(pull.id);
    return { repoId: pull.repoId, files: files.map((f) => f.path) };
  }

  async loadHistoryPull(workspaceId: string, prId: string): Promise<HistoryPull | null> {
    const pull = await this.reads.getPull(workspaceId, prId);
    if (!pull) return null;
    const [files, repo] = await Promise.all([this.reads.getPrFiles(pull.id), this.reads.getRepo(pull.repoId)]);
    if (!repo) return null;
    return {
      number: pull.number,
      repoOwner: repo.owner,
      repoName: repo.name,
      repoFullName: repo.fullName,
      hasClone: !!repo.clonePath,
      files: files.map((f) => f.path),
    };
  }
}
