/* agentStatsQueries — per-agent stats (GET /agents/:id/stats, the agent Stats tab) and the
   cross-agent comparison (GET /agent-performance, also read by the agent cards). Both read one
   stats model over local and CI runs. No 'use client': a server prefetch can import this too. */
import { queryOptions } from "@tanstack/react-query";
import type { AgentPerformance, AgentStats } from "@devdigest/shared";
import { api } from "../api";
import { RECENT_PERIOD, type StatsPeriod } from "../agentStats";

/** Aggregates over days of runs; they don't need refetching on every visit. */
const STATS_STALE_MS = 60_000;

export const agentStatsQueries = {
  all: () => ["agent-stats"] as const,

  agents: () => [...agentStatsQueries.all(), "agent"] as const,
  /** One agent's Stats tab, always the last 30 days (decision Q14). */
  agent: (agentId: string) =>
    queryOptions({
      queryKey: [...agentStatsQueries.agents(), agentId] as const,
      queryFn: () =>
        api.get<AgentStats>(`/agents/${encodeURIComponent(agentId)}/stats?days=${RECENT_PERIOD}`),
      staleTime: STATS_STALE_MS,
    }),

  performanceAll: () => [...agentStatsQueries.all(), "performance"] as const,
  /** Every agent of the workspace over 7 / 30 / 90 days. */
  performance: (days: StatsPeriod) =>
    queryOptions({
      queryKey: [...agentStatsQueries.performanceAll(), days] as const,
      queryFn: () => api.get<AgentPerformance>(`/agent-performance?days=${days}`),
      staleTime: STATS_STALE_MS,
    }),
};
