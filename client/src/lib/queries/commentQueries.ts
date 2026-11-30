/* commentQueries — GitHub review comments of a PR, proxied live (/pulls/:id/comments). */
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { PrReviewComment } from "@devdigest/shared";
import { api, apiPath } from "../api";

export const commentQueries = {
  all: () => ["comments"] as const,

  byPr: (prId: string | null) =>
    queryOptions({
      queryKey: [...commentQueries.all(), "pr", prId] as const,
      queryFn: prId ? () => api.get<PrReviewComment[]>(apiPath`/pulls/${prId}/comments`) : skipToken,
    }),
};
