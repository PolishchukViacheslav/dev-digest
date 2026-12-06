import type { BlastRadiusResponse } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { buildBlastRadius } from './domain.js';
import type { BlastIndex, BlastLog, BlastPullStore } from './ports.js';

export interface BlastServiceDeps {
  store: BlastPullStore;
  index: BlastIndex;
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
}
