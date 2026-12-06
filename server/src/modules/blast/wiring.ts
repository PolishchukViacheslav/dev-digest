import type { Container } from '../../platform/container.js';
import { ReviewRepoBlastStore } from './repository.js';
import { BlastService } from './service.js';

/** The only place that knows both the service and its concrete store. */
export function createBlastService(c: Container): BlastService {
  return new BlastService({ store: new ReviewRepoBlastStore(c.reviewRepo), index: c.repoIntel });
}
