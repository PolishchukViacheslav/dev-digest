/**
 * Intent HTTP module.
 *
 *   GET  /pulls/:id/intent → PrIntentState (stored intent + staleness; never calls the LLM)
 *   POST /pulls/:id/intent → re-derive now from a freshly synced PR snapshot → PrIntentState
 *        404 PR · 500 config_error (no key for the selected provider) ·
 *        502 external_service_error (classifier failed / invalid output)
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { PrIntentState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createIntentService } from './wiring.js';

export default async function intentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createIntentService(app.container);

  app.get('/pulls/:id/intent', { schema: { params: IdParams } }, async (req): Promise<PrIntentState> => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });

  app.post(
    '/pulls/:id/intent',
    { schema: { params: IdParams }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req): Promise<PrIntentState> => {
      const { workspaceId } = await getContext(app.container, req);
      return service.derive(workspaceId, req.params.id, { correlationId: req.id, logger: req.log });
    },
  );
}
