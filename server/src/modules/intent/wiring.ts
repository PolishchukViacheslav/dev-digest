import type { Container } from '../../platform/container.js';
import { resolveFeatureModel } from '../settings/index.js';
import { IntentService } from './service.js';
import { DrizzleIntentStore } from './repository.js';

/**
 * The intent module's composition root. Container getters (`git`, `webFetch`)
 * are read lazily inside getters so building the service stays cheap and
 * touches no adapter until a derivation actually runs.
 */
export function createIntentService(c: Container): IntentService {
  return new IntentService({
    store: new DrizzleIntentStore(c.db),
    resolveModel: (workspaceId) => resolveFeatureModel(c, workspaceId, 'review_intent'),
    getLlm: (provider) => c.llm(provider),
    getGitHub: () => c.github(),
    get git() {
      return c.git;
    },
    get web() {
      return c.webFetch;
    },
    verbose: c.config.promptLogVerbose,
  });
}
