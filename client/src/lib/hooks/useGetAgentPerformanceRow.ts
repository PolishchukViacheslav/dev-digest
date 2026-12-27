import { useQuery } from "@tanstack/react-query";
import { agentStatsQueries } from "../queries/agentStatsQueries";
import { CARD_STATS_WINDOW } from "../statsWindow";

/** One agent's row of the last 30 days of Agent Performance (the agent card line), or null.
 *  Every card shares the one cached /agent-performance?days=30 response. */
export const useGetAgentPerformanceRow = (agentId: string) =>
  useQuery({
    ...agentStatsQueries.performance(CARD_STATS_WINDOW),
    select: (data) => data.agents.find((a) => a.agent_id === agentId) ?? null,
  });
