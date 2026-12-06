import type { SmartDiffSource } from './domain.js';

/** Read-only persistence port for the smart diff. Tenant-scoped by workspaceId. */
export interface SmartDiffStore {
  /** The PR's stored files and its reviews, or null when the PR is not in this workspace. */
  loadPull(workspaceId: string, prId: string): Promise<SmartDiffSource | null>;
}
