import { useMutationState } from "@tanstack/react-query";
import { briefMutations } from "../queries/briefMutations";

/** True while a generation for this PR is pending, also in a component mounted after it started. */
export function useIsGeneratingPrBrief(prId: string): boolean {
  const pending = useMutationState({
    filters: { mutationKey: briefMutations.generate().mutationKey, status: "pending" },
    select: (mutation) => mutation.state.variables,
  });
  return pending.some((variables) => variables === prId);
}
