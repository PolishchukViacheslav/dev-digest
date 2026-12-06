import type { Container } from '../../platform/container.js';
import { DEFAULT_DOC_PATTERN } from './constants.js';
import { FsCloneDocReader } from './infrastructure/clone-docs.js';
import { DrizzleAttachmentStore, DrizzleRepoLookup } from './repository.js';
import { RunContextService } from './run-context.service.js';
import { AttachmentService, ProjectContextService } from './service.js';
import type { ProjectContextFacade } from './types.js';

export function createProjectContextService(c: Container): ProjectContextService {
  return new ProjectContextService({
    repos: new DrizzleRepoLookup(c.db),
    reader: new FsCloneDocReader(),
    usage: { snapshot: (workspaceId) => new DrizzleAttachmentStore(c.db).usageSnapshot(workspaceId) },
    pattern: c.config.projectContextPattern ?? DEFAULT_DOC_PATTERN,
  });
}

export function createAttachmentService(c: Container, docs: ProjectContextService): AttachmentService {
  return new AttachmentService({ attachments: new DrizzleAttachmentStore(c.db), validator: docs });
}

export function createProjectContextFacade(c: Container): ProjectContextFacade {
  return new RunContextService({
    attachments: new DrizzleAttachmentStore(c.db),
    repos: new DrizzleRepoLookup(c.db),
    reader: new FsCloneDocReader(),
    pattern: c.config.projectContextPattern ?? DEFAULT_DOC_PATTERN,
  });
}
