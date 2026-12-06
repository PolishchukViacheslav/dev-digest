import type { PrMeta } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { GitHubClientFactory, PullLookupStore, StoredPull } from './ports.js';
import { deriveReviewStatus } from './status.js';

export interface PullLookupDeps {
  store: PullLookupStore;
  github: GitHubClientFactory;
  now?: () => number;
}

/**
 * Finds one PR of a repo by its GitHub number. `GET /repos/:id/pulls` syncs only
 * the most recent page of PRs, so an older PR (e.g. a closed fixture) is missing
 * from the DB; this imports it from GitHub on demand. Detail (files, commits)
 * still comes from `GET /pulls/:id`, as for any other PR.
 */
export class PullLookupService {
  constructor(private readonly deps: PullLookupDeps) {}

  async getByNumber(workspaceId: string, repoId: string, number: number): Promise<PrMeta> {
    const repo = await this.deps.store.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    const stored = await this.deps.store.findByNumber(workspaceId, repo.id, number);
    if (stored) return this.withReviewStatus(stored);

    let gh;
    try {
      gh = await this.deps.github();
    } catch {
      throw new AppError(
        'github_unavailable',
        `PR #${number} is not imported yet and GitHub is not configured, so it cannot be fetched`,
        503,
      );
    }

    let detail;
    try {
      detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, number);
    } catch (err) {
      // Matched by shape: the port promises `code: 'not_found'` for a missing PR.
      if ((err as { code?: string }).code === 'not_found') {
        throw new NotFoundError(`PR #${number} does not exist in ${repo.fullName}`);
      }
      throw err;
    }

    return this.withReviewStatus(await this.deps.store.upsert(workspaceId, repo.id, detail));
  }

  /** Same status rule as GET /repos/:id/pulls: merge state for closed PRs, review state for open ones. */
  private withReviewStatus({ pr, lastReviewedSha, updatedAt }: StoredPull): PrMeta {
    const status = deriveReviewStatus({
      ghStatus: pr.status,
      lastReviewedSha,
      headSha: pr.head_sha,
      updatedAt,
      now: (this.deps.now ?? Date.now)(),
    });
    return { ...pr, status };
  }
}
