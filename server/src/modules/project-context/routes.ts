import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { MAX_DOC_PATH_CHARS } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createProjectContextService } from './wiring.js';

const ContentQuery = z.object({ path: z.string().min(1).max(MAX_DOC_PATH_CHARS) });

/**
 * Project Context.
 *   GET /repos/:id/context-docs               → ProjectDocList (re-reads the clone)
 *   GET /repos/:id/context-docs/content?path= → ProjectDocContent
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createProjectContextService(app.container);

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
}
