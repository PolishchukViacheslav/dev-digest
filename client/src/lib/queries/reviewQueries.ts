/* reviewQueries — persisted reviews and their findings for a PR (/pulls/:id/reviews). */
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { ReviewRecord } from "@devdigest/shared";
import { api, apiPath } from "../api";

export const reviewQueries = {
  all: () => ["reviews"] as const,

  /** Newest first; each review is one agent's run. */
  byPr: (prId: string | null) =>
    queryOptions({
      queryKey: [...reviewQueries.all(), "pr", prId] as const,
      queryFn: prId ? () => api.get<ReviewRecord[]>(apiPath`/pulls/${prId}/reviews`) : skipToken,
    }),
};
