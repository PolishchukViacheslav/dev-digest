/**
 * Agent stats queries — TanStack Query configuration.
 */

import { queryOptions } from '@tanstack/react-query';
import type { AgentStats, AgentPerformance } from '@devdigest/shared';
import { apiFetch } from '../api.js';

export const agentStatsQueries = {
  all: () => ['agent-stats'] as const,

  byAgent: (agentId: string, days: number = 30) =>
    queryOptions({
      queryKey: ['agent-stats', agentId, days],
      queryFn: async () => {
        const response = await apiFetch(`/agents/${agentId}/stats?days=${days}`);
        return response.json() as Promise<AgentStats>;
      },
      staleTime: 1000 * 60 * 5, // 5 minutes
    }),

  performance: (days: number = 30) =>
    queryOptions({
      queryKey: ['agent-performance', days],
      queryFn: async () => {
        const response = await apiFetch(`/agent-performance?days=${days}`);
        return response.json() as Promise<AgentPerformance>;
      },
      staleTime: 1000 * 60 * 5, // 5 minutes
    }),
};
