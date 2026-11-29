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
   * Draft from the accepted candidates — all of them, or the subset in `ids` (one skill per
   * subset). Rebuilt each time the modal opens — never served stale.
   */
  skillDraft: (repoId: string, ids: string[] = []) =>
    queryOptions({
      queryKey: [...conventionQueries.all(), "skill-draft", repoId, [...ids].sort().join(",")] as const,
      queryFn: () =>
        api.get<ConventionSkillDraft>(
          `/repos/${repoId}/conventions/skill-draft${ids.length ? `?ids=${encodeURIComponent(ids.join(","))}` : ""}`,
        ),
      staleTime: 0,
      gcTime: 0,
    }),
};
