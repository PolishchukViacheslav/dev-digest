/* conventionQueries — candidates extracted for a repo (/repos/:id/conventions) and the
   skill draft built from the accepted ones. No 'use client': a server prefetch can import it. */
import { queryOptions } from "@tanstack/react-query";
import type { ConventionList, ConventionSkillDraft } from "@devdigest/shared";
import { api } from "../api";

export const conventionQueries = {
  all: () => ["conventions"] as const,

  list: (repoId: string) =>
    queryOptions({
      queryKey: [...conventionQueries.all(), "list", repoId] as const,
      queryFn: () => api.get<ConventionList>(`/repos/${repoId}/conventions`),
    }),

  /**
   * Draft from the accepted candidates: all of them (`ids` undefined) or the ticked subset, one
   * skill per subset. An empty subset has nothing to draft, so the query stays idle. Rebuilt each
   * time the modal opens — never served stale.
   */
  skillDraft: (repoId: string, ids?: string[]) =>
    queryOptions({
      queryKey: [
        ...conventionQueries.all(),
        "skill-draft",
        repoId,
        ids ? [...ids].sort().join(",") : "all",
      ] as const,
      queryFn: () =>
        api.get<ConventionSkillDraft>(
          `/repos/${repoId}/conventions/skill-draft${ids ? `?ids=${encodeURIComponent(ids.join(","))}` : ""}`,
        ),
      enabled: ids === undefined || ids.length > 0,
      staleTime: 0,
      gcTime: 0,
    }),
};
