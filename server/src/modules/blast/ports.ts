import type { GitClient } from '@devdigest/shared';
import type { RepoIntel } from '../repo-intel/types.js';

/** A stored PR reduced to what the blast radius needs. */
export interface BlastPull {
  repoId: string;
  /** Every persisted changed path, deleted files included. */
  files: string[];
}

/** Read-only persistence port. Tenant-scoped by workspaceId. */
export interface BlastPullStore {
  /** The PR's repo and changed paths, or null when the PR is not in this workspace. */
  loadPull(workspaceId: string, prId: string): Promise<BlastPull | null>;
}

/** The only repo-intel capability used: the precomputed index read. */
export type BlastIndex = Pick<RepoIntel, 'getBlastRadius'>;

/** A stored PR reduced to what its prior-PR history needs. */
export interface HistoryPull {
  number: number;
  repoOwner: string;
  repoName: string;
  repoFullName: string;
  /** False when the repo has no clone path yet. */
  hasClone: boolean;
  /** Every persisted changed path, deleted files included. */
  files: string[];
}

/** Read-only persistence port for the history read. Tenant-scoped by workspaceId. */
export interface HistoryPullStore {
  /** The PR with its repo coordinates, or null when the PR is not in this workspace. */
  loadHistoryPull(workspaceId: string, prId: string): Promise<HistoryPull | null>;
}

/** The only git capability used: `git log` of a path on the clone's HEAD. */
export type HistoryGit = Pick<GitClient, 'log'>;

/** Structured logger (Fastify's `req.log` fits). */
export interface BlastLog {
  info(obj: Record<string, unknown>, msg: string): void;
  warn?(obj: Record<string, unknown>, msg: string): void;
}
