import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DocAttachments, MAX_DOC_PATH_CHARS } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createAttachmentService, createProjectContextService } from './wiring.js';

/** An attach request names the repo whose clone the paths are checked against (never stored). */
const AttachBody = DocAttachments.extend({ repo_id: z.string().uuid() });

const ContentQuery = z.object({ path: z.string().min(1).max(MAX_DOC_PATH_CHARS) });

/**
 * Project Context.
 *   GET /repos/:id/context-docs               → ProjectDocList (re-reads the clone)
 *   GET /repos/:id/context-docs/content?path= → ProjectDocContent
 *   GET|PUT /agents/:id/context-docs          → DocAttachments (PUT body adds repo_id)
 *   GET /agents/:id/context-docs/inherited    → InheritedDoc[]
 *   GET|PUT /skills/:id/context-docs          → DocAttachments (PUT body adds repo_id)
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createProjectContextService(app.container);
  const attachments = createAttachmentService(app.container, service);

  app.get('/repos/:id/context-docs', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listDocs(workspaceId, req.params.id);
  });

  app.get(
    '/repos/:id/context-docs/content',
    { schema: { params: IdParams, querystring: ContentQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getDocContent(workspaceId, req.params.id, req.query.path);
    },
  );

  app.get('/agents/:id/context-docs', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return attachments.getAgentAttachments(workspaceId, req.params.id);
  });

  app.put('/agents/:id/context-docs', { schema: { params: IdParams, body: AttachBody } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return attachments.setAgentAttachments(workspaceId, req.params.id, req.body.repo_id, req.body.paths);
  });

  app.get('/agents/:id/context-docs/inherited', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return attachments.getInherited(workspaceId, req.params.id);
  });

  app.get('/skills/:id/context-docs', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return attachments.getSkillAttachments(workspaceId, req.params.id);
  });

  app.put('/skills/:id/context-docs', { schema: { params: IdParams, body: AttachBody } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return attachments.setSkillAttachments(workspaceId, req.params.id, req.body.repo_id, req.body.paths);
  });
}
