import { useMutationState } from "@tanstack/react-query";
import { onboardingMutations } from "../queries/onboardingMutations";

/** True while a generation for this repo is pending, also in a component mounted after it started. */
export function useIsGeneratingOnboardingTour(repoId: string): boolean {
  const pending = useMutationState({
    filters: { mutationKey: onboardingMutations.generate().mutationKey, status: "pending" },
    select: (mutation) => mutation.state.variables,
  });
  return pending.some((variables) => variables === repoId);
}
