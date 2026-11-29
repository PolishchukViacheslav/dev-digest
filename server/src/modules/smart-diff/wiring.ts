import type { Container } from '../../platform/container.js';
import { ReviewRepoSmartDiffStore } from './repository.js';
import { SmartDiffService } from './service.js';

/** The only place that knows both the service and its concrete store. */
export function createSmartDiffService(c: Container): SmartDiffService {
  return new SmartDiffService({ store: new ReviewRepoSmartDiffStore(c.reviewRepo) });
}
