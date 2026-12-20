import { useQuery } from "@tanstack/react-query";
import { RECENT_PERIOD } from "../agentStats";
import { agentStatsQueries } from "../queries/agentStatsQueries";

/** One agent's row of the last 30 days of Agent Performance (the agent card line), or null.
 *  Every card shares the one cached /agent-performance?days=30 response. */
export const useGetAgentPerformanceRow = (agentId: string) =>
  useQuery({
    ...agentStatsQueries.performance(RECENT_PERIOD),
    select: (data) => data.agents.find((a) => a.agent_id === agentId) ?? null,
  });
