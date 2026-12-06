import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BlastRadiusResponse } from "@devdigest/shared";

/** Blast radius of a PR (`GET /pulls/:id/blast`): read from the repo-intel index, no model call. */
export const blastQueries = {
  all: () => ["blast"] as const,
  details: () => [...blastQueries.all(), "detail"] as const,
  detail: (prId: string) =>
    queryOptions({
      queryKey: [...blastQueries.details(), prId] as const,
      queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    }),
};
