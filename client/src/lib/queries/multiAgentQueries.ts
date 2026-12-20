/* multiAgentQueries — multi-agent runs, the recent-runs list and per-agent time estimates. No
   'use client': a server prefetch can import it too. Reads only: nothing here starts a model call. */
import { queryOptions } from "@tanstack/react-query";
import type { AgentEstimate, MultiAgentRun, MultiAgentRunSummary } from "@devdigest/shared";
import { api } from "../api";

/** How often a running multi-agent run refetches (ms). */
export const MULTI_AGENT_POLL_MS = 1500;

export const multiAgentQueries = {
  all: () => ["multi-agent"] as const,

  /** Mean duration and cost of each agent's last finished runs; `sample_runs` 0 = no history. */
  estimates: () =>
    queryOptions({
      queryKey: [...multiAgentQueries.all(), "estimates"] as const,
      queryFn: () => api.get<AgentEstimate[]>("/agent-estimates"),
    }),

  /** The 10 most recent multi-agent runs, newest first. */
  recent: () =>
    queryOptions({
      queryKey: [...multiAgentQueries.all(), "recent"] as const,
      queryFn: () => api.get<MultiAgentRunSummary[]>("/multi-agent-runs"),
    }),

  details: () => [...multiAgentQueries.all(), "detail"] as const,

  /** One run with its columns and conflicts; idle until a run id is given; refetches every 1.5 s while it is `running`. */
  detail: (runId: string | null | undefined) =>
    queryOptions({
      queryKey: [...multiAgentQueries.details(), runId] as const,
      queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${encodeURIComponent(runId ?? "")}`),
      enabled: !!runId,
      refetchInterval: (query) => (query.state.data?.status === "running" ? MULTI_AGENT_POLL_MS : false),
    }),
};
