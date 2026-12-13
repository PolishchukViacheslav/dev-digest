import type { Container } from '../../platform/container.js';
import { DrizzlePullLookupStore } from './repository.js';
import { PullLookupService } from './service.js';

/** The only place that knows both the PR lookup service and its concrete store. */
export function createPullLookupService(c: Container): PullLookupService {
  return new PullLookupService({
    store: new DrizzlePullLookupStore(c.db),
    github: () => c.github(),
  });
}
