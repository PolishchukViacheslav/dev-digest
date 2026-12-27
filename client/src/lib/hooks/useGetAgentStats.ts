import { useQuery } from "@tanstack/react-query";
import { agentStatsQueries } from "../queries/agentStatsQueries";
import type { StatsWindowParam } from "../statsWindow";

/** One agent's stats over the window (the agent editor's Stats tab). */
export const useGetAgentStats = (agentId: string, window: StatsWindowParam) =>
  useQuery(agentStatsQueries.agent(agentId, window));
