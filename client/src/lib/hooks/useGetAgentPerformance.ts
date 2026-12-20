/**
 * useGetAgentPerformance — fetch agent performance comparison.
 */

import { useSuspenseQuery } from '@tanstack/react-query';
import { agentStatsQueries } from '../queries/agentStatsQueries.js';

export function useGetAgentPerformance(days: number = 30) {
  return useSuspenseQuery(agentStatsQueries.performance(days));
}
