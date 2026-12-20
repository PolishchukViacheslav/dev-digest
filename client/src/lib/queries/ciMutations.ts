/* ciMutations — CI export (open_pr, zip) and refresh. No 'use client'.
   onSuccess invalidates ciQueries.all() so the installations and runs lists refetch.
   zip downloads the blob directly via raw fetch; preview is a query that burns an API call. */
import { mutationOptions } from "@tanstack/react-query";
import type { CiExport, CiExportInputBody, CiRefreshResult } from "@devdigest/shared";
import { ApiError, api } from "../api";
import { API_BASE } from "../env";
import { ciQueries } from "./ciQueries";

export const ciMutations = {
  /** Install CI (open_pr action) — opens a PR in the target repo. */
  install: () =>
    mutationOptions({
      mutationFn: ({ agentId, input }: { agentId: string; input: CiExportInputBody }) =>
        api.post<CiExport>(`/agents/${encodeURIComponent(agentId)}/export-ci`, {
          ...input,
          action: "open_pr",
        }),
      meta: { inlineError: true },
    }),

  /** Download CI files as a zip. Raw fetch since the response is a Blob,
      not JSON. Maps non-OK to ApiError like apiFetch. */
  downloadZip: () =>
    mutationOptions({
      mutationFn: async ({
        agentId,
        input,
      }: {
        agentId: string;
        input: CiExportInputBody;
      }): Promise<Blob> => {
        const res = await fetch(`${API_BASE}/agents/${encodeURIComponent(agentId)}/export-ci`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...input, action: "zip" }),
        });

        if (!res.ok) {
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
          throw new ApiError(message, res.status, code, details);
        }

        return res.blob();
      },
      meta: { inlineError: true },
    }),

  /** Refresh CI runs — downloads completed artifacts from GitHub and ingests them. */
  refresh: () =>
    mutationOptions({
      mutationFn: () => api.post<CiRefreshResult>(`/ci/refresh`),
      meta: { inlineError: true },
    }),
};
