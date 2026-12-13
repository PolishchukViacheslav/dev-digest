import type { Container } from '../../platform/container.js';
import { ReviewRepoBlastStore } from './repository.js';
import { BlastService } from './service.js';

/** The only place that knows both the service and its concrete store. */
export function createBlastService(c: Container): BlastService {
  const store = new ReviewRepoBlastStore(c.reviewRepo);
  return new BlastService({ store, index: c.repoIntel, history: { store, git: c.git } });
}
