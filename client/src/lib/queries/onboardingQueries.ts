import { queryOptions } from "@tanstack/react-query";
import type { OnboardingTourState } from "@devdigest/shared";
import { api } from "../api";

export const onboardingQueries = {
  all: () => ["onboarding-tour"] as const,
  details: () => [...onboardingQueries.all(), "detail"] as const,
  detail: (repoId: string) =>
    queryOptions({
      queryKey: [...onboardingQueries.details(), repoId] as const,
      queryFn: () => api.get<OnboardingTourState>(`/repos/${repoId}/onboarding`),
    }),
};
