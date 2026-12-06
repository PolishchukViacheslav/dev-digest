import type { Container } from '../../platform/container.js';
import { DEFAULT_DOC_PATTERN } from './constants.js';
import { FsCloneDocReader } from './infrastructure/clone-docs.js';
import { DrizzleRepoLookup } from './repository.js';
import { ProjectContextService } from './service.js';
import type { UsageReader } from './ports.js';

/** Placeholder until the attachment store exists: nothing is attached, so every `used_by` is 0. */
const emptyUsage: UsageReader = {
  snapshot: async () => ({ agents: [], skills: [], links: [] }),
};

export function createProjectContextService(c: Container): ProjectContextService {
  return new ProjectContextService({
    repos: new DrizzleRepoLookup(c.db),
    reader: new FsCloneDocReader(),
    usage: emptyUsage,
    pattern: c.config.projectContextPattern ?? DEFAULT_DOC_PATTERN,
  });
}
