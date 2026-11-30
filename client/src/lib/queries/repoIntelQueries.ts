/* repoIntelQueries — the repo-intel index state of a repo (GET /repos/:id/index-state;
   not wired to a screen yet). */
import { queryOptions, skipToken } from "@tanstack/react-query";
import { api, apiPath } from "../api";

/** The part of the server's IndexState the status badge and the resync poll need (repo-intel
    types live server-side, not in @devdigest/shared). */
export interface RepoIntelState {
  status: "full" | "partial" | "degraded" | "failed";
  filesIndexed: number;
  filesSkipped: number;
  /** Advances when a resync writes a new index row → the UI's completion signal. */
  lastIndexedSha: string;
  updatedAt: string;
  degraded?: boolean;
  degradedReason?: string;
  reason?: string;
}

export const repoIntelQueries = {
  all: () => ["repo-intel"] as const,

  state: (repoId: string | null) =>
    queryOptions({
      queryKey: [...repoIntelQueries.all(), "state", repoId] as const,
      queryFn: repoId ? () => api.get<RepoIntelState>(apiPath`/repos/${repoId}/index-state`) : skipToken,
    }),
};
