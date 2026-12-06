import type { GitHubClient, PrMeta } from '@devdigest/shared';

/** The repo fields a PR lookup needs: tenancy check + the GitHub coordinates. */
export interface PullRepo {
  id: string;
  owner: string;
  name: string;
  fullName: string;
}

/**
 * A stored PR plus what the review-status rule needs. `pr.status` holds GitHub's
 * merge state (the DB column); the service turns it into the review status the
 * PR list shows (deriveReviewStatus), so both endpoints mean the same thing.
 */
export interface StoredPull {
  pr: PrMeta;
  lastReviewedSha: string | null;
  updatedAt: Date | null;
}

/** Persistence for looking up / importing a single PR by its number. */
export interface PullLookupStore {
  findRepo(workspaceId: string, repoId: string): Promise<PullRepo | null>;
  findByNumber(workspaceId: string, repoId: string, number: number): Promise<StoredPull | null>;
  /** Idempotent on (repo_id, number); returns the stored PR with its id. */
  upsert(workspaceId: string, repoId: string, pr: PrMeta): Promise<StoredPull>;
}

/** Resolves the GitHub client lazily (it throws when no token is configured). */
export type GitHubClientFactory = () => Promise<GitHubClient>;
