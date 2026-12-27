import { useQuery } from "@tanstack/react-query";
import { agentStatsQueries } from "../queries/agentStatsQueries";
import type { StatsWindowParam } from "../statsWindow";

/** Every agent's runs, cost, duration and accept rate over the window (Agent Performance). */
export const useGetAgentPerformance = (window: StatsWindowParam) =>
  useQuery(agentStatsQueries.performance(window));
