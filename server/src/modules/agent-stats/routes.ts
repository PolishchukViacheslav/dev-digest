import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AgentStats, AgentPerformance } from '@devdigest/shared';
import { createAgentStatsService } from './wiring.js';
import { getContext } from '../_shared/context.js';
import { parseStatsWindow } from './domain/window.js';

/**
 * `?days=` XOR `?from=&to=`. The schema only lets strings through (a repeated parameter arrives as
 * an array); the window rules (presets, real dates, ranges, today) are applied by `parseStatsWindow`,
 * which answers 400 `invalid_window` — a Zod refinement would answer 422 and cannot read the clock.
 */
const param = z.union([z.string(), z.array(z.string())]).optional();
export const WindowQuery = z.object({ days: param, from: param, to: param });

/**
 * Agent stats module — per-agent statistics and performance tracking.
 */
const agentStatsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const service = createAgentStatsService(app.container);

  // GET /agents/:id/stats — per-agent statistics (Stats tab, CI-AC26–29)
  app.get(
    '/agents/:id/stats',
    { schema: { params: z.object({ id: z.string().uuid() }), querystring: WindowQuery } },
    async (request): Promise<AgentStats> => {
      const startedAt = Date.now();
      const window = parseStatsWindow(request.query, new Date());
      const { workspaceId } = await getContext(app.container, request);
      const stats = await service.stats(workspaceId, request.params.id, window);
      request.log.info(
        {
          endpoint: 'agent_stats',
          window_kind: window.kind,
          days: window.days,
          agents: 1,
          runs: stats.runs,
          duration_ms: Date.now() - startedAt,
        },
        'agent stats served',
      );
      return stats;
    },
  );

  // GET /agent-performance — agent performance comparison (CI-AC30–33)
  app.get('/agent-performance', { schema: { querystring: WindowQuery } }, async (request): Promise<AgentPerformance> => {
    const startedAt = Date.now();
    const window = parseStatsWindow(request.query, new Date());
    const { workspaceId } = await getContext(app.container, request);
    const performance = await service.performance(workspaceId, window);
    request.log.info(
      {
        endpoint: 'agent_performance',
        window_kind: window.kind,
        days: window.days,
        agents: performance.agent_count,
        runs: performance.runs_total,
        duration_ms: Date.now() - startedAt,
      },
      'agent performance served',
    );
    return performance;
  });
};

export default agentStatsRoutes;
