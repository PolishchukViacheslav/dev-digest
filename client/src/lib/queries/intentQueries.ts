import { queryOptions } from "@tanstack/react-query";
import type { PrIntentState } from "@devdigest/shared";
import { api } from "../api";

export const intentQueries = {
  all: () => ["intent"] as const,
  details: () => [...intentQueries.all(), "detail"] as const,
  detail: (prId: string) =>
    queryOptions({
      queryKey: [...intentQueries.details(), prId] as const,
      queryFn: () => api.get<PrIntentState>(`/pulls/${prId}/intent`),
    }),
};
