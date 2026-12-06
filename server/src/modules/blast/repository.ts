import type * as t from '../../db/schema.js';
import type { PullRow } from '../../db/rows.js';
import type { BlastPull, BlastPullStore } from './ports.js';

/**
 * The reads this module needs from the shared review store (`container.reviewRepo`).
 * Declared structurally so this module doesn't import the reviews module's
 * internals (R8).
 */
export interface PullFileReads {
  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined>;
  getPrFiles(prId: string): Promise<(typeof t.prFiles.$inferSelect)[]>;
}

/** BlastPullStore over the stored PR files. Rows never leave this file (R4). */
export class ReviewRepoBlastStore implements BlastPullStore {
  constructor(private readonly reads: PullFileReads) {}

  async loadPull(workspaceId: string, prId: string): Promise<BlastPull | null> {
    // The workspace check comes first: the file read is keyed by PR only.
    const pull = await this.reads.getPull(workspaceId, prId);
    if (!pull) return null;
    const files = await this.reads.getPrFiles(pull.id);
    return { repoId: pull.repoId, files: files.map((f) => f.path) };
  }
}
