import { useQuery } from "@tanstack/react-query";
import { agentStatsQueries } from "../queries/agentStatsQueries";

/** One agent's stats over the last 30 days (the agent editor's Stats tab). */
export const useGetAgentStats = (agentId: string) => useQuery(agentStatsQueries.agent(agentId));
