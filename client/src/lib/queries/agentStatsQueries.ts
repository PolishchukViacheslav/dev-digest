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
        return apiFetch<AgentStats>(`/agents/${agentId}/stats?days=${days}`);
      },
      staleTime: 1000 * 60 * 5, // 5 minutes
    }),

  performance: (days: number = 30) =>
    queryOptions({
      queryKey: ['agent-performance', days],
      queryFn: async () => {
        return apiFetch<AgentPerformance>(`/agent-performance?days=${days}`);
      },
      staleTime: 1000 * 60 * 5, // 5 minutes
    }),
};
