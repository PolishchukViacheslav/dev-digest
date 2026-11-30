/* runQueries — agent runs of a PR (/pulls/:id/runs, /pulls/:id/runs/active) and one run's
   saved trace (/runs/:id/trace). Both PR-scoped lists sit under `byPrAll(prId)`, so one
   invalidation refreshes everything a finished run changes. */
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { RunSummary, RunTrace } from "@devdigest/shared";
import { api, apiPath } from "../api";

/** An in-flight run, as GET /pulls/:id/runs/active returns it. */
export interface ActiveRun {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  ran_at: string | null;
}

/** Poll a PR's runs this often while one is running, so the lists clear themselves. */
const RUN_POLL_MS = 4000;

export const runQueries = {
  all: () => ["runs"] as const,

  /** Every run list of one PR (history + active). */
  byPrAll: (prId: string | null) => [...runQueries.all(), "pr", prId] as const,

  /** Every run of a PR — done, failed (with error), cancelled, running. DB-backed, so it
      survives reloads; polls while anything is running. */
  byPr: (prId: string | null) =>
    queryOptions({
      queryKey: [...runQueries.byPrAll(prId), "list"] as const,
      queryFn: prId ? () => api.get<RunSummary[]>(apiPath`/pulls/${prId}/runs`) : skipToken,
      refetchInterval: (query) =>
        (query.state.data ?? []).some((r) => r.status === "running") ? RUN_POLL_MS : false,
    }),

  /** In-flight runs of a PR (status='running' on the server): survives navigation and
      reloads, and polls while non-empty so it clears itself when the runs finish. */
  activeByPr: (prId: string | null) =>
    queryOptions({
      queryKey: [...runQueries.byPrAll(prId), "active"] as const,
      queryFn: prId ? () => api.get<ActiveRun[]>(apiPath`/pulls/${prId}/runs/active`) : skipToken,
      refetchInterval: (query) => ((query.state.data?.length ?? 0) > 0 ? RUN_POLL_MS : false),
    }),

  traces: () => [...runQueries.all(), "trace"] as const,
  /** The whole saved trace of one run (config, stats, prompt assembly, tool calls, raw
      output, log). It exists only once the run has finished: a 404 is not retried. */
  trace: (runId: string | null) =>
    queryOptions({
      queryKey: [...runQueries.traces(), runId] as const,
      queryFn: runId ? () => api.get<RunTrace>(apiPath`/runs/${runId}/trace`) : skipToken,
      retry: false,
    }),
};
