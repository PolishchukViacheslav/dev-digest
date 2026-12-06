import type { GitHubClient, PrMeta } from '@devdigest/shared';

/** The repo fields a PR lookup needs: tenancy check + the GitHub coordinates. */
export interface PullRepo {
  id: string;
  owner: string;
  name: string;
  fullName: string;
}

/** Persistence for looking up / importing a single PR by its number. */
export interface PullLookupStore {
  findRepo(workspaceId: string, repoId: string): Promise<PullRepo | null>;
  findByNumber(workspaceId: string, repoId: string, number: number): Promise<PrMeta | null>;
  /** Idempotent on (repo_id, number); returns the stored PR with its id. */
  upsert(workspaceId: string, repoId: string, pr: PrMeta): Promise<PrMeta>;
}

/** Resolves the GitHub client lazily (it throws when no token is configured). */
export type GitHubClientFactory = () => Promise<GitHubClient>;
