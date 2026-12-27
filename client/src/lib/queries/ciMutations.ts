/* ciMutations — CI export (open_pr, zip), refresh and the agent's "Fail CI on". No 'use client'.
   Installs and refreshes invalidate the installations and runs lists (not the preview, which an
   open wizard would refetch). Every mutation shows its error inline, so the global toast stays quiet. */
import { mutationOptions } from "@tanstack/react-query";
import type { Agent, CiExport, CiExportInputBody, CiFailOn, CiRefreshResult } from "@devdigest/shared";
import { ApiError, api } from "../api";
import { API_BASE } from "../env";
import { agentStatsQueries } from "./agentStatsQueries";
import { ciQueries } from "./ciQueries";

/** Install input: the wizard's choices plus the edited CI file. `action` is set by the mutation. */
export type CiInstallInput = { agentId: string; input: Omit<CiExportInputBody, "action"> };

/** The agent query keys owned by the legacy `lib/hooks/agents.ts` (no factory there yet). */
const agentDetailKey = (agentId: string) => ["agent", agentId] as const;
const agentListKey = ["agents"] as const;

const exportPath = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/export-ci`;

/** A non-OK fetch response as the same ApiError `apiFetch` throws (code, message, details). */
async function toApiError(res: Response): Promise<ApiError> {
  let code: string | undefined;
  let message = `${res.status} ${res.statusText}`;
  let details: unknown;
  try {
    const body = await res.json();
    if (body?.error) {
      code = body.error.code;
      message = body.error.message ?? message;
      details = body.error.details;
    }
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(message, res.status, code, details);
}

export const ciMutations = {
  /** Commit every Preview file on `devdigest/ci` and open (or update) the setup PR. */
  install: () =>
    mutationOptions({
      mutationFn: ({ agentId, input }: CiInstallInput) =>
        api.post<CiExport>(exportPath(agentId), { ...input, action: "open_pr" }),
      onSuccess: (_data, _vars, _result, context) => {
        context.client.invalidateQueries({ queryKey: ciQueries.installationsAll() });
        context.client.invalidateQueries({ queryKey: ciQueries.runsAll() });
      },
      meta: { inlineError: true },
    }),

  /** The Preview files as one zip (records a Manual installation). Raw fetch: the body is binary. */
  downloadZip: () =>
    mutationOptions({
      mutationFn: async ({ agentId, input }: CiInstallInput): Promise<Blob> => {
        let res: Response;
        try {
          res = await fetch(`${API_BASE}${exportPath(agentId)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ...input, action: "zip" }),
          });
        } catch (e) {
          throw new ApiError(
            `Cannot reach the DevDigest engine at ${API_BASE}. Is the API running?`,
            0,
            "network_error",
            e,
          );
        }
        if (!res.ok) throw await toApiError(res);
        return res.blob();
      },
      onSuccess: (_data, _vars, _result, context) => {
        context.client.invalidateQueries({ queryKey: ciQueries.installationsAll() });
      },
      meta: { inlineError: true },
    }),

  /** Ingest new completed GitHub Actions runs and update setup-PR states. */
  refresh: () =>
    mutationOptions({
      mutationKey: [...ciQueries.all(), "refresh"] as const,
      mutationFn: () => api.post<CiRefreshResult>("/ci/refresh"),
      onSuccess: (_data, _vars, _result, context) => {
        context.client.invalidateQueries({ queryKey: ciQueries.installationsAll() });
        context.client.invalidateQueries({ queryKey: ciQueries.runsAll() });
        // New CI runs change the stats: refetch the ones on screen for their current window.
        context.client.invalidateQueries({ queryKey: agentStatsQueries.all() });
      },
      meta: { inlineError: true },
    }),

  /** Save the agent's `ci_fail_on` at once. It bumps the agent's config version, so installations
   *  turn "Update available": their list is refetched. Serialized so rapid clicks land in order. */
  setFailOn: () =>
    mutationOptions({
      mutationKey: [...ciQueries.all(), "fail-on"] as const,
      scope: { id: "ci-fail-on" },
      mutationFn: ({ agentId, ciFailOn }: { agentId: string; ciFailOn: CiFailOn }) =>
        api.put<Agent>(`/agents/${encodeURIComponent(agentId)}`, { ci_fail_on: ciFailOn }),
      onSuccess: (agent, _vars, _result, context) => {
        context.client.setQueryData(agentDetailKey(agent.id), agent);
        context.client.invalidateQueries({ queryKey: agentListKey });
        context.client.invalidateQueries({ queryKey: ciQueries.installationsAll() });
      },
    }),
};
