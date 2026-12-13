/* evalQueries — eval cases, runs, comparison and dashboard. No 'use client': a server prefetch can
   import it too. Reads only: nothing here starts a model call. */
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type {
  EvalCasePreview,
  EvalCaseSummary,
  EvalDashboard,
  EvalRunComparison,
  EvalRunList,
} from "@devdigest/shared";
import { api } from "../api";

/** How often the runs and dashboard lists refetch while a run is still `running`. */
export const EVAL_POLL_MS = 2000;

/** Poll only while the listed runs contain a `running` one, so a settled list never refetches. */
function pollWhileRunning(data: EvalRunList | undefined): number | false {
  return data?.runs.some((r) => r.status === "running") ? EVAL_POLL_MS : false;
}

function dashboardHasRunningRun(data: EvalDashboard | undefined): number | false {
  if (!data) return false;
  const running =
    data.recent_runs.some((r) => r.status === "running") ||
    data.agents.some((a) => a.latest?.status === "running");
  return running ? EVAL_POLL_MS : false;
}

export const evalQueries = {
  all: () => ["eval"] as const,

  /** Draft of a case for one triaged finding. Always fresh, never retried: a 422 is a final answer. */
  preview: (findingId: string) =>
    queryOptions({
      queryKey: [...evalQueries.all(), "preview", findingId] as const,
      queryFn: () => api.get<EvalCasePreview>(`/findings/${findingId}/eval-case-preview`),
      retry: false,
      staleTime: 0,
    }),

  casesAll: (agentId: string) => [...evalQueries.all(), "cases", agentId] as const,

  /**
   * The agent's cases with their latest outcome. The latest finished run id is part of the key, so
   * the outcomes refetch by themselves when a run finishes; the old list stays on screen meanwhile.
   */
  cases: (agentId: string, latestFinishedRunId: string | null) =>
    queryOptions({
      queryKey: [...evalQueries.casesAll(agentId), latestFinishedRunId ?? "none"] as const,
      queryFn: () => api.get<EvalCaseSummary[]>(`/agents/${agentId}/eval-cases`),
      placeholderData: keepPreviousData,
    }),

  runsAll: (agentId: string) => [...evalQueries.all(), "runs", agentId] as const,

  runs: (agentId: string) =>
    queryOptions({
      queryKey: [...evalQueries.runsAll(agentId), "list"] as const,
      queryFn: () => api.get<EvalRunList>(`/agents/${agentId}/eval-runs`),
      refetchInterval: (query) => pollWhileRunning(query.state.data),
    }),

  compare: (agentId: string, base: string, head: string) =>
    queryOptions({
      queryKey: [...evalQueries.runsAll(agentId), "compare", base, head] as const,
      queryFn: () =>
        api.get<EvalRunComparison>(
          `/agents/${agentId}/eval-runs/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`,
        ),
      enabled: base !== head,
    }),

  dashboardKey: () => [...evalQueries.all(), "dashboard"] as const,

  dashboard: () =>
    queryOptions({
      queryKey: evalQueries.dashboardKey(),
      queryFn: () => api.get<EvalDashboard>("/eval/dashboard"),
      refetchInterval: (query) => dashboardHasRunningRun(query.state.data),
    }),
};
