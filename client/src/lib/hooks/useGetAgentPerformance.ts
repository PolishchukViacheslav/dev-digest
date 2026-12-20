import { useQuery } from "@tanstack/react-query";
import type { StatsPeriod } from "../agentStats";
import { agentStatsQueries } from "../queries/agentStatsQueries";

/** Every agent's runs, cost, duration and accept rate over the period (Agent Performance). */
export const useGetAgentPerformance = (days: StatsPeriod) => useQuery(agentStatsQueries.performance(days));
