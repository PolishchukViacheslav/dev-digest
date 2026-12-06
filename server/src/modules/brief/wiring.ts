import type { Container } from '../../platform/container.js';
import { createBlastService } from '../blast/index.js';
import { resolveFeatureModel } from '../settings/index.js';
import { ProjectContextDocsSource } from './infrastructure/project-docs.js';
import { DrizzleBriefStore } from './repository.js';
import { BriefService } from './service.js';

/**
 * The brief module's composition root. Container getters are read lazily inside the
 * adapters so building the service touches nothing until a brief is read or generated.
 */
export function createBriefService(c: Container): BriefService {
  return new BriefService({
    store: new DrizzleBriefStore(c.db),
    intent: { get: (workspaceId, prId) => c.intent.get(workspaceId, prId) },
    blast: createBlastService(c),
    docs: new ProjectContextDocsSource({
      listEnabled: (workspaceId) => c.agentsRepo.listEnabled(workspaceId),
      resolveDocsForAgents: (workspaceId, agentIds, repoId) =>
        c.projectContext.resolveDocsForAgents(workspaceId, agentIds, repoId),
      readDocs: (workspaceId, repoId, paths) => c.projectContext.readDocs(workspaceId, repoId, paths),
    }),
    resolveModel: (workspaceId) => resolveFeatureModel(c, workspaceId, 'risk_brief'),
    getLlm: (provider) => c.llm(provider),
    getGitHub: () => c.github(),
    verbose: c.config.promptLogVerbose,
  });
}
