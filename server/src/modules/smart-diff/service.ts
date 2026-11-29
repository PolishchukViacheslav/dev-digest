import type { SmartDiff } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { buildSmartDiff, selectLatestReviewPerAgent } from './domain.js';
import type { SmartDiffStore } from './ports.js';

export interface SmartDiffServiceDeps {
  store: SmartDiffStore;
}

/**
 * Reviewer-ordered diff of a PR. Deterministic: reads stored files and findings
 * only. There is no LLM or GitHub dependency, so viewing it never calls a model.
 */
export class SmartDiffService {
  constructor(private readonly deps: SmartDiffServiceDeps) {}

  async getForPull(workspaceId: string, prId: string): Promise<SmartDiff> {
    const source = await this.deps.store.loadPull(workspaceId, prId);
    if (!source) throw new NotFoundError('Pull request not found');
    const anchors = selectLatestReviewPerAgent(source.reviews).flatMap((r) => r.findings);
    return buildSmartDiff(source.files, anchors);
  }
}
