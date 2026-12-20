/**
 * useGetAgentStats — fetch per-agent statistics.
 */

import { useSuspenseQuery } from '@tanstack/react-query';
import { agentStatsQueries } from '../queries/agentStatsQueries.js';

export function useGetAgentStats(agentId: string, days: number = 30) {
  return useSuspenseQuery(agentStatsQueries.byAgent(agentId, days));
}
