/* ciQueries — CI installations, runs and the export preview. No 'use client': server prefetch can
   import it too. The preview is a dry-run POST; it writes nothing and calls no GitHub API. */
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type {
  CiExport,
  CiInstallation,
  CiRun,
  CiRunStatus,
  CiPostAs,
  CiTarget,
  CiTrigger,
} from "@devdigest/shared";
import { api } from "../api";

/** Filters of `GET /ci/runs`; every field is optional and absent means "all". */
export interface CiRunsFilter {
  days?: 7 | 30 | 90;
  agent?: string;
  repo?: string;
  status?: CiRunStatus;
  source?: "gha";
  limit?: number;
}

/** What the preview is generated from. The CI-file override is left out on purpose: the server
 *  previews the generated file, and an edit must not refetch the preview on every keystroke. */
export interface CiPreviewInput {
  repo: string;
  target: CiTarget;
  triggers: CiTrigger[];
  post_as: CiPostAs;
}

function runsSearch(filter: CiRunsFilter): string {
  const params = new URLSearchParams();
  if (filter.days) params.set("days", String(filter.days));
  if (filter.agent) params.set("agent", filter.agent);
  if (filter.repo) params.set("repo", filter.repo);
  if (filter.status) params.set("status", filter.status);
  if (filter.source) params.set("source", filter.source);
  if (filter.limit) params.set("limit", String(filter.limit));
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const ciQueries = {
  all: () => ["ci"] as const,

  /** Prefix of every agent's installations list (refresh and install invalidate it). */
  installationsAll: () => [...ciQueries.all(), "installations"] as const,
  /** All installations of one agent, with update_available, runs_ingested and last_run. */
  installations: (agentId: string) =>
    queryOptions({
      queryKey: [...ciQueries.installationsAll(), agentId] as const,
      queryFn: () => api.get<CiInstallation[]>(`/agents/${encodeURIComponent(agentId)}/ci-installations`),
    }),

  /** Prefix of every CI runs list (refresh and install invalidate it). */
  runsAll: () => [...ciQueries.all(), "runs"] as const,
  /** Ingested CI runs, newest first. Keeps the previous rows on screen while a new filter loads. */
  runs: (filter: CiRunsFilter = {}) =>
    queryOptions({
      queryKey: [...ciQueries.runsAll(), filter] as const,
      queryFn: () => api.get<CiRun[]>(`/ci/runs${runsSearch(filter)}`),
      placeholderData: keepPreviousData,
    }),

  /** The files an export would create (dry run). Always fresh: the agent, its skills and memory
   *  may have changed since the last look. */
  preview: (agentId: string, input: CiPreviewInput) =>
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
