import { queryOptions } from "@tanstack/react-query";
import { api, apiPath } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";

/** Reviewer-ordered diff of a PR (`GET /pulls/:id/smart-diff`): deterministic, no model call. */
export const smartDiffQueries = {
  all: () => ["smart-diff"] as const,
  details: () => [...smartDiffQueries.all(), "detail"] as const,
  detail: (prId: string) =>
    queryOptions({
      queryKey: [...smartDiffQueries.details(), prId] as const,
      queryFn: () => api.get<SmartDiffResponse>(apiPath`/pulls/${prId}/smart-diff`),
    }),
};
