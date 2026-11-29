import type { Container } from '../../platform/container.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { resolveFeatureModel } from '../settings/index.js';
import { ConventionsService } from './service.js';
import { DrizzleConventionStore } from './repository.js';

/** Builds the service with its concrete store, repo-intel, checkout reader, model and skill store. */
export function createConventionsService(c: Container): ConventionsService {
  return new ConventionsService({
    store: new DrizzleConventionStore(c.db),
    sampler: c.repoIntel,
    // The clone is untrusted: contained reads refuse symlink escapes and huge files.
    checkout: { read: (root, rel) => readContainedFile(root, rel) },
    resolveModel: (workspaceId) => resolveFeatureModel(c, workspaceId, 'conventions'),
    getLLM: (provider) => c.llm(provider),
    skills: c.skillStore,
  });
}
