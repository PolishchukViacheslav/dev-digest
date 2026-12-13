import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadiusResponse, PriorPrsResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createBlastService } from './wiring.js';

/**
 * Blast radius — symbols declared in the PR's files, their callers and the
 * endpoints/crons that depend on them, read from the repo-intel index.
 *   GET /pulls/:id/blast → BlastRadiusResponse (validated on the way out)
 *   GET /pulls/:id/history → PriorPrsResponse (prior PRs touching the same files, from the clone's git log)
 * Read-only and deterministic: no GitHub sync, no parsing, no model call.
 */
export default async function blastRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createBlastService(app.container);

  app.get(
    '/pulls/:id/blast',
    { schema: { params: IdParams, response: { 200: BlastRadiusResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getForPull(workspaceId, req.params.id, req.log);
    },
  );

  app.get(
    '/pulls/:id/history',
    { schema: { params: IdParams, response: { 200: PriorPrsResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getHistory(workspaceId, req.params.id, req.log);
    },
  );
}
