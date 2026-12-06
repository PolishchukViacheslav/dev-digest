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

/** Structured logger (Fastify's `req.log` fits). */
export interface BlastLog {
  info(obj: Record<string, unknown>, msg: string): void;
}
