/**
 * PR brief HTTP module.
 *
 *   GET  /pulls/:id/brief → PrBriefState (stored brief + staleness; never calls the LLM)
 *   POST /pulls/:id/brief → generate now (one structured model call) → PrBriefState
 *        404 PR · 422 no known changed files / input too large · 500 config_error (no key) ·
 *        502 external_service_error (provider failed / invalid output); the old record is kept
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBriefState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createBriefService } from './wiring.js';

export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createBriefService(app.container);

  app.get(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: PrBriefState } } },
    async (req): Promise<PrBriefState> => {
      const { workspaceId } = await getContext(app.container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  app.post(
    '/pulls/:id/brief',
    {
      schema: { params: IdParams, response: { 200: PrBriefState } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req): Promise<PrBriefState> => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id, { correlationId: req.id, logger: req.log });
    },
  );
}
