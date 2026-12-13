import type { BlastRadiusResponse, PriorPrsResponse } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { buildBlastRadius } from './domain.js';
import { HISTORY_COMMITS_PER_FILE, HISTORY_MAX_FILES } from './constants.js';
import { buildPriorPrs } from './history.js';
import type { BlastIndex, BlastLog, BlastPullStore, HistoryGit, HistoryPullStore } from './ports.js';

export interface BlastServiceDeps {
  store: BlastPullStore;
  index: BlastIndex;
  /** Prior-PR history; without it the history read degrades to empty. */
  history?: { store: HistoryPullStore; git: HistoryGit };
}

/**
 * Blast radius of a PR: the symbols its files declare, who calls them, and the
 * endpoints/crons that depend on them. Deterministic: ONE read of the repo-intel
 * index built at clone/resync time. No parsing here and no model dependency.
 */
export class BlastService {
  constructor(private readonly deps: BlastServiceDeps) {}

  async getForPull(workspaceId: string, prId: string, log?: BlastLog): Promise<BlastRadiusResponse> {
    const started = Date.now();
    const pull = await this.deps.store.loadPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const result = await this.deps.index.getBlastRadius(pull.repoId, pull.files);
    const response = buildBlastRadius(result);

    log?.info(
      {
        prId,
        repoId: pull.repoId,
        files: pull.files.length,
        // index_partial is still served from the index; only other degraded reasons are ripgrep.
        source: response.degraded && response.reason !== 'index_partial' ? 'fallback' : 'index',
        reason: response.reason,
        indexed_sha: response.indexed_sha,
        ...response.counts,
        ms: Date.now() - started,
      },
      'blast: read repo-intel index',
    );
    return response;
  }

  /**
   * Prior PRs that touched the same files: first-parent history of the repo
   * clone, one `git log` per changed file. No clone (or git failing) degrades
   * to an empty list rather than an error.
   */
  async getHistory(workspaceId: string, prId: string, log?: BlastLog): Promise<PriorPrsResponse> {
    const h = this.deps.history;
    if (!h) return { history: [], degraded: true };
    const pull = await h.store.loadHistoryPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    if (!pull.hasClone) {
      log?.warn?.({ prId, repo: pull.repoFullName }, 'blast history: repo has no clone');
      return { history: [], degraded: true };
    }
    const repo = { owner: pull.repoOwner, name: pull.repoName };
    try {
      const perFile = await Promise.all(
        pull.files.slice(0, HISTORY_MAX_FILES).map(async (file) => ({
          file,
          commits: await h.git.log(repo, file, { firstParent: true, maxCount: HISTORY_COMMITS_PER_FILE }),
        })),
      );
      const history = buildPriorPrs(perFile, {
        repoFullName: pull.repoFullName,
        repoName: pull.repoName,
        selfNumber: pull.number,
      });
      return { history, degraded: false };
    } catch (err) {
      log?.warn?.({ prId, repo: pull.repoFullName, err: String(err) }, 'blast history: git log failed');
      return { history: [], degraded: true };
    }
  }
}
