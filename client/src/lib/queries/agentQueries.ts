/* agentQueries — reviewer agents (/agents). */
import { queryOptions } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import { api, apiPath } from "../api";

export const agentQueries = {
  all: () => ["agents"] as const,

  lists: () => [...agentQueries.all(), "list"] as const,
  list: () =>
    queryOptions({
      queryKey: agentQueries.lists(),
      queryFn: () => api.get<Agent[]>("/agents"),
    }),

  details: () => [...agentQueries.all(), "detail"] as const,
  detail: (agentId: string) =>
    queryOptions({
      queryKey: [...agentQueries.details(), agentId] as const,
      queryFn: () => api.get<Agent>(apiPath`/agents/${agentId}`),
    }),
};
