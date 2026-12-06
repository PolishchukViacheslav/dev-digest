import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { SmartDiffResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createSmartDiffService } from './wiring.js';

/**
 * Smart Diff — the PR's files grouped by role (core → tests → wiring → docs →
 * boilerplate) with the lines cited by the latest review of each agent.
 *   GET /pulls/:id/smart-diff → SmartDiffResponse (validated on the way out)
 * Read-only and deterministic: no GitHub sync, no model call.
 */
export default async function smartDiffRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createSmartDiffService(app.container);

  app.get(
    '/pulls/:id/smart-diff',
    { schema: { params: IdParams, response: { 200: SmartDiffResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getForPull(workspaceId, req.params.id);
    },
  );
}
