/* agentStatsQueries — per-agent stats (GET /agents/:id/stats, the agent Stats tab) and the
   cross-agent comparison (GET /agent-performance, also read by the agent cards). Both read one
   stats model over local and CI runs, for the window the page URL carries. Keys carry the window's
   query string. No 'use client': a server prefetch can import this too. */
import { queryOptions } from "@tanstack/react-query";
import type { AgentPerformance, AgentStats } from "@devdigest/shared";
import { api } from "../api";
import { type StatsWindowParam, windowQueryString } from "../statsWindow";

/** Aggregates over days of runs; they don't need refetching on every visit. */
const STATS_STALE_MS = 60_000;

export const agentStatsQueries = {
  all: () => ["agent-stats"] as const,

  agents: () => [...agentStatsQueries.all(), "agent"] as const,
  /** One agent's Stats tab over the chosen window. */
  agent: (agentId: string, window: StatsWindowParam) => {
    const qs = windowQueryString(window);
    return queryOptions({
      queryKey: [...agentStatsQueries.agents(), agentId, qs] as const,
      queryFn: () => api.get<AgentStats>(`/agents/${encodeURIComponent(agentId)}/stats?${qs}`),
      staleTime: STATS_STALE_MS,
    });
  },

  performanceAll: () => [...agentStatsQueries.all(), "performance"] as const,
  /** Every agent of the workspace over the chosen window. */
  performance: (window: StatsWindowParam) => {
    const qs = windowQueryString(window);
    return queryOptions({
      queryKey: [...agentStatsQueries.performanceAll(), qs] as const,
      queryFn: () => api.get<AgentPerformance>(`/agent-performance?${qs}`),
      staleTime: STATS_STALE_MS,
    });
  },
};
