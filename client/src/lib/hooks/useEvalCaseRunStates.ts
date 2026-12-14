import { useMutationState } from "@tanstack/react-query";
import type { EvalCaseRun } from "@devdigest/shared";
import { evalMutations, type RunSavedCaseInput } from "../queries/evalMutations";

export type EvalCaseRunState = {
  status: "idle" | "pending" | "success" | "error";
  error: Error | null;
  data: EvalCaseRun | undefined;
};

/**
 * The latest Run case of each saved case in this session, by case id: pending ones drive a row's
 * "running…" state even when the run was started from a modal that has since closed.
 */
export function useEvalCaseRunStates(): ReadonlyMap<string, EvalCaseRunState> {
  const states = useMutationState({
    filters: { mutationKey: evalMutations.caseRunKeys.saved() },
    select: (m) => ({
      caseId: (m.state.variables as RunSavedCaseInput | undefined)?.caseId ?? "",
      status: m.state.status,
      error: m.state.error,
      data: m.state.data as EvalCaseRun | undefined,
    }),
  });
  // Mutations are listed oldest first, so a later run of the same case wins.
  return new Map(states.map(({ caseId, ...state }) => [caseId, state]));
}
