import { fileURLToPath } from 'node:url';
import type { Container } from '../../platform/container.js';
import { CiExportService } from './application/export.service.js';
import { CiRefreshService } from './application/refresh.service.js';
import { CiQueryService } from './application/query.service.js';
import { CiRepository } from './repository.js';
import { FileSystemRunnerBundle } from './infrastructure/runner-bundle.js';
import { BashSyntaxCheck } from './infrastructure/shell-check.js';
import { AgentsCiSource } from './infrastructure/agent-source.js';
import type { CiLogger } from './ports.js';

/** The built runner shipped to target repositories: `agent-runner/dist/` at the repository root. */
export const RUNNER_BUNDLE_DIR = fileURLToPath(new URL('../../../../agent-runner/dist/', import.meta.url));

export interface CiServices {
  exportService: CiExportService;
  refreshService: CiRefreshService;
  queryService: CiQueryService;
}

/** Composition root of the CI module: services over the app container's db, agents and GitHub client. */
export function createCiServices(c: Container, logger: CiLogger): CiServices {
  const store = new CiRepository(c.db);
  const github = () => c.github();

  return {
    exportService: new CiExportService({
      store,
      agentSource: new AgentsCiSource(c.agentsRepo),
      runnerBundle: new FileSystemRunnerBundle(RUNNER_BUNDLE_DIR),
      shellCheck: new BashSyntaxCheck(),
      github,
      logger,
    }),
    refreshService: new CiRefreshService({ store, github, logger }),
    queryService: new CiQueryService({ store }),
  };
}
