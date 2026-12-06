import { useMutation } from "@tanstack/react-query";
import { onboardingMutations } from "../queries/onboardingMutations";

export const useGenerateOnboardingTour = () => useMutation(onboardingMutations.generate());
