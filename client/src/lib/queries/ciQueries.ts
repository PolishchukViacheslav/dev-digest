/* ciQueries — CI installations, runs, preview. No 'use client': server prefetch can
   import it too. Reads only: nothing here starts a network call except the preview,
   which is a query that burns an API call each time. */
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { CiExport, CiExportInputBody, CiInstallation, CiRun, CiRefreshResult } from "@devdigest/shared";
import { api } from "../api";

export const ciQueries = {
  all: () => ["ci"] as const,

  /** All installations for an agent. */
  installations: (agentId: string) =>
    queryOptions({
      queryKey: [...ciQueries.all(), "installations", agentId] as const,
      queryFn: () => api.get<CiInstallation[]>(`/agents/${encodeURIComponent(agentId)}/ci-installations`),
    }),

  /** All CI runs with optional filters. */
  runs: (filters?: {
    days?: number;
    agent?: string;
    repo?: string;
    status?: string;
    source?: string;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.days) params.append("days", String(filters.days));
    if (filters?.agent) params.append("agent", filters.agent);
    if (filters?.repo) params.append("repo", filters.repo);
    if (filters?.status) params.append("status", filters.status);
    if (filters?.source) params.append("source", filters.source);
    if (filters?.limit) params.append("limit", String(filters.limit));

    const queryStr = params.toString();
    return queryOptions({
      queryKey: [...ciQueries.all(), "runs", filters] as const,
      queryFn: () => api.get<CiRun[]>(`/ci/runs?${queryStr}`),
      placeholderData: keepPreviousData,
    });
  },

  /** Preview of CI export — files to be created. POST as a query since it
      takes parameters and has no server-side effects (dry run). Always fresh. */
  preview: (agentId: string, input: CiExportInputBody) =>
    queryOptions({
      queryKey: [...ciQueries.all(), "preview", agentId, input] as const,
      queryFn: () =>
        api.post<CiExport>(`/agents/${encodeURIComponent(agentId)}/export-ci`, {
          ...input,
          action: "preview",
        }),
      staleTime: 0,
      retry: false,
    }),
};
