/* evalQueries — eval cases, runs, comparison and dashboard. No 'use client': a server prefetch can
   import it too. Reads only: nothing here starts a model call. Cases and runs belong to an owner, an
   agent (/agents/:id/…) or a skill (/skills/:id/…); the agent-only factories delegate to the owner ones. */
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type {
  EvalCase,
  EvalCasePreview,
  EvalCaseSummary,
  EvalDashboard,
  EvalRunComparison,
  EvalRunList,
} from "@devdigest/shared";
import { api } from "../api";

/** The agent or skill that owns eval cases and runs. */
export type EvalOwner = { kind: "agent" | "skill"; id: string };

export const agentOwner = (id: string): EvalOwner => ({ kind: "agent", id });
export const skillOwner = (id: string): EvalOwner => ({ kind: "skill", id });

/** API path of an owner: `/agents/:id` or `/skills/:id`. */
export function evalOwnerPath(owner: EvalOwner): string {
  return `/${owner.kind === "agent" ? "agents" : "skills"}/${encodeURIComponent(owner.id)}`;
}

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

  /** Prefix of an owner's case list and case details. */
  casesAll: (owner: EvalOwner) => [...evalQueries.all(), "cases", owner.kind, owner.id] as const,

  /**
   * The owner's cases with their latest outcome. The latest finished suite run id is part of the key, so
   * the outcomes refetch by themselves when a run finishes; the old list stays on screen meanwhile.
   */
  ownerCases: (owner: EvalOwner, latestFinishedRunId: string | null) =>
    queryOptions({
      queryKey: [...evalQueries.casesAll(owner), "list", latestFinishedRunId ?? "none"] as const,
      queryFn: () => api.get<EvalCaseSummary[]>(`${evalOwnerPath(owner)}/eval-cases`),
      placeholderData: keepPreviousData,
    }),

  /** An agent's cases (EvalAgentView). */
  cases: (agentId: string, latestFinishedRunId: string | null) =>
    evalQueries.ownerCases(agentOwner(agentId), latestFinishedRunId),

  /** One case with its frozen input, for the case editor. */
  caseDetail: (owner: EvalOwner, caseId: string) =>
    queryOptions({
      queryKey: [...evalQueries.casesAll(owner), "detail", caseId] as const,
      queryFn: () => api.get<EvalCase>(`${evalOwnerPath(owner)}/eval-cases/${encodeURIComponent(caseId)}`),
    }),

  runsAll: (owner: EvalOwner) => [...evalQueries.all(), "runs", owner.kind, owner.id] as const,

  /** The owner's suite runs, newest first; refetches every EVAL_POLL_MS while one is running. */
  ownerRuns: (owner: EvalOwner) =>
    queryOptions({
      queryKey: [...evalQueries.runsAll(owner), "list"] as const,
      queryFn: () => api.get<EvalRunList>(`${evalOwnerPath(owner)}/eval-runs`),
      refetchInterval: (query) => pollWhileRunning(query.state.data),
    }),

  runs: (agentId: string) => evalQueries.ownerRuns(agentOwner(agentId)),

  compare: (agentId: string, base: string, head: string) =>
    queryOptions({
      queryKey: [...evalQueries.runsAll(agentOwner(agentId)), "compare", base, head] as const,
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
