import { useQuery } from "@tanstack/react-query";
import { onboardingQueries } from "../queries/onboardingQueries";

export const useGetOnboardingTour = (repoId: string) => useQuery(onboardingQueries.detail(repoId));
