import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { AgentStats, AgentPerformance } from '@devdigest/shared';
import { createAgentStatsService } from './wiring.js';
import { getContext } from '../_shared/context.js';
import { NotFoundError } from '../../platform/errors.js';

/**
 * Agent stats module — per-agent statistics and performance tracking.
 */
const agentStatsRoutes: FastifyPluginAsync = async (app) => {
  const service = createAgentStatsService(app.container);

  // GET /agents/:id/stats — per-agent statistics
  app.get(
    '/agents/:id/stats',
    { schema: { params: z.object({ id: z.string().uuid() }), querystring: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) } },
    async (request) => {
      const { workspaceId } = await getContext(app.container, request);
      const { id } = request.params as { id: string };
      const { days } = request.query as { days: number };

      try {
        return await service.stats(workspaceId, id, days);
      } catch (error) {
        if ((error as Error).message.includes('Agent not found')) {
          throw new NotFoundError('Agent not found');
        }
        throw error;
      }
    },
  );

  // GET /agent-performance — agent performance comparison
  app.get(
    '/agent-performance',
    { schema: { querystring: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) } },
    async (request) => {
      const { workspaceId } = await getContext(app.container, request);
      const { days } = request.query as { days: number };

      return await service.performance(workspaceId, days);
    },
  );
};

export default agentStatsRoutes;
