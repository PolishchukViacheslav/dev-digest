/* evalMutations — eval case writes and starting a run. Cache rules live here; UI reactions
   (toast, closing a modal) go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type { EvalCase, EvalCaseCreate, EvalCasePatch, EvalRunSummary } from "@devdigest/shared";
import { api } from "../api";
import { evalQueries } from "./evalQueries";

export const evalMutations = {
  /** Save a case from a triaged finding. The case's agent is the one that produced the finding. */
  createCase: () =>
    mutationOptions({
      mutationFn: (input: { findingId: string; body: EvalCaseCreate }) =>
        api.post<EvalCase>(`/findings/${input.findingId}/eval-case`, input.body),
      onSuccess: (evalCase, _vars, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.casesAll(evalCase.agent_id) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),

  updateCase: () =>
    mutationOptions({
      mutationFn: (input: { agentId: string; caseId: string; patch: EvalCasePatch }) =>
        api.patch<EvalCase>(`/agents/${input.agentId}/eval-cases/${input.caseId}`, input.patch),
      onSuccess: (_evalCase, { agentId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: evalQueries.casesAll(agentId) }),
    }),

  deleteCase: () =>
    mutationOptions({
      mutationFn: (input: { agentId: string; caseId: string }) =>
        api.del<void>(`/agents/${input.agentId}/eval-cases/${input.caseId}`),
      onSuccess: (_data, { agentId }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.casesAll(agentId) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),

  /** Start a run. 409 / 422 / 500 answers are shown inline by the caller, and a retry could double-start. */
  startRun: () =>
    mutationOptions({
      mutationFn: (agentId: string) => api.post<EvalRunSummary>(`/agents/${agentId}/eval-runs`),
      retry: false,
      meta: { inlineError: true },
      onSuccess: (_run, agentId, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.runsAll(agentId) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),
};
