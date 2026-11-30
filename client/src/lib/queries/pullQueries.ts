/* pullQueries — a repo's pull requests (/repos/:id/pulls) and one PR (/pulls/:id). */
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { PrDetail, PrMeta } from "@devdigest/shared";
import { api, apiPath } from "../api";

/** Re-sync PR statuses from GitHub this often while a page is open (the AppShell badge polls too). */
const PULLS_REFRESH_MS = 60_000;

export const pullQueries = {
  all: () => ["pulls"] as const,

  lists: () => [...pullQueries.all(), "list"] as const,
  list: (repoId: string | null) =>
    queryOptions({
      queryKey: [...pullQueries.lists(), repoId] as const,
      queryFn: repoId ? () => api.get<PrMeta[]>(apiPath`/repos/${repoId}/pulls`) : skipToken,
      // Auto-refresh PR statuses: every minute while the page is open, and whenever the
      // window regains focus.
      refetchInterval: PULLS_REFRESH_MS,
      refetchOnWindowFocus: true,
    }),

  details: () => [...pullQueries.all(), "detail"] as const,
  detail: (prId: string | null) =>
    queryOptions({
      queryKey: [...pullQueries.details(), prId] as const,
      queryFn: prId ? () => api.get<PrDetail>(apiPath`/pulls/${prId}`) : skipToken,
    }),
};
