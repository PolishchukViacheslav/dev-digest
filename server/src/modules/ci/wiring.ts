import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CiExportService } from './application/export.service.js';
import { CiRefreshService } from './application/refresh.service.js';
import { CiQueryService } from './application/query.service.js';
import { CiRepository } from './repository.js';
import { FileSystemRunnerBundle } from './infrastructure/runner-bundle.js';
import { BashSyntaxCheck } from './infrastructure/shell-check.js';
import { StructuralAgentSource } from './infrastructure/agent-source.js';
import type { CiLogger } from './ports.js';

export interface CiModuleContext {
  db: any;
  memoryRepo: any;
  github: () => any;
  agentsRepo: any;
  skillsModule: any;
}

export interface CiServices {
  exportService: CiExportService;
  refreshService: CiRefreshService;
  queryService: CiQueryService;
}

/**
 * Wire up all CI module services and their dependencies.
 * This is called from modules/index.ts.
 */
export function createCiServices(context: CiModuleContext, logger: CiLogger): CiServices {
  // Bundle path: ../(agent-runner/dist/)
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const runnerDir = join(__dirname, '../../../../agent-runner/dist');

  // Create stores and adapters
  const store = new CiRepository({
    db: context.db,
    memoryRepo: context.memoryRepo,
  });

  const runnerBundle = new FileSystemRunnerBundle(runnerDir);
  const shellCheck = new BashSyntaxCheck();
  const agentSource = new StructuralAgentSource(context.agentsRepo, context.skillsModule);

  // Create services
  const exportService = new CiExportService({
    store,
    agentSource,
    runnerBundle,
    shellCheck,
    github: context.github,
    logger,
  });

  const refreshService = new CiRefreshService({
    store,
    github: context.github,
    logger,
  });

  const queryService = new CiQueryService({
    store,
  });

  return {
    exportService,
    refreshService,
    queryService,
  };
}
