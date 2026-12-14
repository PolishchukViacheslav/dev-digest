/* evalMutations — eval case writes, single-case runs and starting a suite run. Cache rules live here;
   UI reactions (toast, closing a modal) go in the mutate() callbacks at the call site. Runs and case
   writes show their errors inline (meta.inlineError) and are never retried: a retry could double-start
   a model call. */
import { mutationOptions } from "@tanstack/react-query";
import type {
  EvalCase,
  EvalCaseCreate,
  EvalCaseDraft,
  EvalCasePatch,
  EvalCaseRun,
  EvalFindingCaseDraft,
  EvalManualCaseCreate,
  EvalRunSummary,
} from "@devdigest/shared";
import { api } from "../api";
import { agentOwner, type EvalOwner, evalOwnerPath, evalQueries, skillOwner } from "./evalQueries";

export type RunSavedCaseInput = {
  owner: EvalOwner;
  caseId: string;
  /** Executing agent of a skill-owned case; ignored for an agent owner. */
  agentId?: string;
};

export type RunDraftCaseInput = { owner: EvalOwner; draft: EvalCaseDraft };

export type StartOwnerRunInput = {
  owner: EvalOwner;
  /** Executing agent of a skill run; omitted → the server picks (latest run's agent, else first enabled). */
  agentId?: string;
};

/** Owner of a stored case (exactly one of agent_id / skill_id is set). */
function ownerOfCase(evalCase: Pick<EvalCase, "agent_id" | "skill_id">): EvalOwner | null {
  if (evalCase.agent_id) return agentOwner(evalCase.agent_id);
  if (evalCase.skill_id) return skillOwner(evalCase.skill_id);
  return null;
}

/** Mutation keys of single-case runs; rows read pending saved-case runs through useMutationState. */
const caseRunKeys = {
  all: () => [...evalQueries.all(), "case-run"] as const,
  saved: () => [...caseRunKeys.all(), "saved"] as const,
  draft: () => [...caseRunKeys.all(), "draft"] as const,
  finding: () => [...caseRunKeys.all(), "finding"] as const,
};

export const evalMutations = {
  caseRunKeys,

  /** Save a case from a triaged finding. The case's agent is the one that produced the finding. */
  createCase: () =>
    mutationOptions({
      mutationFn: (input: { findingId: string; body: EvalCaseCreate }) =>
        api.post<EvalCase>(`/findings/${input.findingId}/eval-case`, input.body),
      onSuccess: (evalCase, _vars, _onMutateResult, { client }) => {
        const owner = ownerOfCase(evalCase);
        return Promise.all([
          owner ? client.invalidateQueries({ queryKey: evalQueries.casesAll(owner) }) : undefined,
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]);
      },
    }),

  /** New eval case typed in the editor (diff + PR text + expectation). */
  createManualCase: () =>
    mutationOptions({
      mutationFn: (input: { owner: EvalOwner; body: EvalManualCaseCreate }) =>
        api.post<EvalCase>(`${evalOwnerPath(input.owner)}/eval-cases`, input.body),
      retry: false,
      meta: { inlineError: true },
      onSuccess: (_evalCase, { owner }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.casesAll(owner) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),

  updateCase: () =>
    mutationOptions({
      mutationFn: (input: { owner: EvalOwner; caseId: string; patch: EvalCasePatch }) =>
        api.patch<EvalCase>(
          `${evalOwnerPath(input.owner)}/eval-cases/${encodeURIComponent(input.caseId)}`,
          input.patch,
        ),
      retry: false,
      meta: { inlineError: true },
      onSuccess: (_evalCase, { owner }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: evalQueries.casesAll(owner) }),
    }),

  deleteCase: () =>
    mutationOptions({
      mutationFn: (input: { owner: EvalOwner; caseId: string }) =>
        api.del<void>(`${evalOwnerPath(input.owner)}/eval-cases/${encodeURIComponent(input.caseId)}`),
      onSuccess: (_data, { owner }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.casesAll(owner) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),

  /** Run one saved case (5–60 s). The server stores it, so the owner's case outcomes are refetched. */
  runSavedCase: () =>
    mutationOptions({
      mutationKey: caseRunKeys.saved(),
      mutationFn: ({ owner, caseId, agentId }: RunSavedCaseInput) =>
        api.post<EvalCaseRun>(
          `${evalOwnerPath(owner)}/eval-cases/${encodeURIComponent(caseId)}/runs`,
          owner.kind === "skill" && agentId ? { agent_id: agentId } : {},
        ),
      retry: false,
      meta: { inlineError: true },
      onSuccess: (_run, { owner }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: evalQueries.casesAll(owner) }),
    }),

  /** Run an unsaved case as typed in the editor. Nothing is stored (run_id null), so no cache changes. */
  runDraftCase: () =>
    mutationOptions({
      mutationKey: caseRunKeys.draft(),
      mutationFn: ({ owner, draft }: RunDraftCaseInput) =>
        api.post<EvalCaseRun>(`${evalOwnerPath(owner)}/eval-case-runs`, draft),
      retry: false,
      meta: { inlineError: true },
    }),

  /** Run the "Turn into eval case" draft of a finding with its producing agent. Nothing is stored. */
  runFindingDraft: () =>
    mutationOptions({
      mutationKey: caseRunKeys.finding(),
      mutationFn: (input: { findingId: string; body: EvalFindingCaseDraft }) =>
        api.post<EvalCaseRun>(`/findings/${encodeURIComponent(input.findingId)}/eval-case-run`, input.body),
      retry: false,
      meta: { inlineError: true },
    }),

  /** Start an agent's suite run. 409 / 422 / 500 answers are shown inline by the caller. */
  startRun: () =>
    mutationOptions({
      mutationFn: (agentId: string) => api.post<EvalRunSummary>(`/agents/${agentId}/eval-runs`),
      retry: false,
      meta: { inlineError: true },
      onSuccess: (_run, agentId, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.runsAll(agentOwner(agentId)) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),

  /** Start an agent's or a skill's suite run ("Run all evals"). A skill run always sends a JSON body. */
  startOwnerRun: () =>
    mutationOptions({
      mutationFn: ({ owner, agentId }: StartOwnerRunInput) =>
        owner.kind === "agent"
          ? api.post<EvalRunSummary>(`${evalOwnerPath(owner)}/eval-runs`)
          : api.post<EvalRunSummary>(`${evalOwnerPath(owner)}/eval-runs`, agentId ? { agent_id: agentId } : {}),
      retry: false,
      meta: { inlineError: true },
      onSuccess: (_run, { owner }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: evalQueries.runsAll(owner) }),
          client.invalidateQueries({ queryKey: evalQueries.dashboardKey() }),
        ]),
    }),
};
