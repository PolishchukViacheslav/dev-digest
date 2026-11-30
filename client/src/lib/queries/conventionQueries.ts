/* conventionQueries — candidates extracted for a repo (/repos/:id/conventions) and the
   skill draft built from the accepted ones. No 'use client': a server prefetch can import it. */
import { queryOptions } from "@tanstack/react-query";
import type { ConventionList, ConventionSkillDraft } from "@devdigest/shared";
import { api, apiPath } from "../api";

export const conventionQueries = {
  all: () => ["conventions"] as const,

  list: (repoId: string) =>
    queryOptions({
      queryKey: [...conventionQueries.all(), "list", repoId] as const,
      queryFn: () => api.get<ConventionList>(apiPath`/repos/${repoId}/conventions`),
    }),

  /** Rebuilt from the current accepted set each time the modal opens — never served stale. */
  skillDraft: (repoId: string) =>
    queryOptions({
      queryKey: [...conventionQueries.all(), "skill-draft", repoId] as const,
      queryFn: () => api.get<ConventionSkillDraft>(apiPath`/repos/${repoId}/conventions/skill-draft`),
      staleTime: 0,
      gcTime: 0,
    }),
};
