import { queryOptions } from "@tanstack/react-query";
import type { PrBriefState } from "@devdigest/shared";
import { api } from "../api";

export const briefQueries = {
  all: () => ["brief"] as const,
  details: () => [...briefQueries.all(), "detail"] as const,
  detail: (prId: string) =>
    queryOptions({
      queryKey: [...briefQueries.details(), prId] as const,
      queryFn: () => api.get<PrBriefState>(`/pulls/${prId}/brief`),
    }),
};
