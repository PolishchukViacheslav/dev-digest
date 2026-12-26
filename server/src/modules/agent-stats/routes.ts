import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AgentStats, AgentPerformance } from '@devdigest/shared';
import { createAgentStatsService } from './wiring.js';
import { getContext } from '../_shared/context.js';
import { DEFAULT_STATS_PERIOD, STATS_PERIODS, type StatsPeriod } from './constants.js';

/** `?days=` — one of the periods of decision Q14 (7 / 30 / 90), default 30. */
export const PeriodQuery = z.object({
  days: z.coerce
    .number()
    .int()
    .default(DEFAULT_STATS_PERIOD)
    .refine((d): d is StatsPeriod => (STATS_PERIODS as readonly number[]).includes(d), {
      message: `days must be one of ${STATS_PERIODS.join(', ')}`,
    }),
});

/**
 * Agent stats module — per-agent statistics and performance tracking.
 */
const agentStatsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const service = createAgentStatsService(app.container);

  // GET /agents/:id/stats — per-agent statistics (Stats tab, CI-AC26–29)
  app.get(
    '/agents/:id/stats',
    { schema: { params: z.object({ id: z.string().uuid() }), querystring: PeriodQuery } },
    async (request): Promise<AgentStats> => {
      const { workspaceId } = await getContext(app.container, request);
      return service.stats(workspaceId, request.params.id, request.query.days);
    },
  );

  // GET /agent-performance — agent performance comparison (CI-AC30–33)
  app.get(
    '/agent-performance',
    { schema: { querystring: PeriodQuery } },
    async (request): Promise<AgentPerformance> => {
      const { workspaceId } = await getContext(app.container, request);
      return service.performance(workspaceId, request.query.days);
    },
  );
};

export default agentStatsRoutes;
