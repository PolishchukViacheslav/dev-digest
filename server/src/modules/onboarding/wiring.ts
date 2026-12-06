import type { Container } from '../../platform/container.js';
import { resolveFeatureModel } from '../settings/index.js';
import { FsCloneReader } from './infrastructure/clone-reader.js';
import { DrizzleOnboardingStore } from './repository.js';
import { OnboardingService } from './service.js';

/**
 * The onboarding module's composition root. `c.repoIntel` is read lazily inside each method so
 * building the service touches nothing until a tour is read or generated.
 */
export function createOnboardingService(c: Container): OnboardingService {
  return new OnboardingService({
    store: new DrizzleOnboardingStore(c.db),
    index: {
      getIndexState: (repoId) => c.repoIntel.getIndexState(repoId),
      getRankedFiles: (repoId) => c.repoIntel.getRankedFiles(repoId),
      getCriticalPaths: (repoId) => c.repoIntel.getCriticalPaths(repoId),
      getSymbolsInFiles: (repoId, paths) => c.repoIntel.getSymbolsInFiles(repoId, paths),
      getRepoFileFacts: (repoId) => c.repoIntel.getRepoFileFacts(repoId),
    },
    clone: new FsCloneReader(),
    resolveModel: (workspaceId) => resolveFeatureModel(c, workspaceId, 'onboarding'),
    getLlm: (provider) => c.llm(provider),
    verbose: c.config.promptLogVerbose,
  });
}
