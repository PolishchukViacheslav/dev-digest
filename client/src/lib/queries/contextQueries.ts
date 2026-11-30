/* contextQueries — project context files of a repo (/repos/:id/context; A3, not wired to a
   screen yet). */
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { SpecFile } from "@devdigest/shared";
import { api, apiPath } from "../api";

export const contextQueries = {
  all: () => ["context"] as const,

  files: (repoId: string | null) =>
    queryOptions({
      queryKey: [...contextQueries.all(), "files", repoId] as const,
      queryFn: repoId ? () => api.get<SpecFile[]>(apiPath`/repos/${repoId}/context`) : skipToken,
    }),
};
