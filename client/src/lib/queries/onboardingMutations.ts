import { mutationOptions } from "@tanstack/react-query";
import type { OnboardingTourState } from "@devdigest/shared";
import { api } from "../api";
import { onboardingQueries } from "./onboardingQueries";

export const onboardingMutations = {
  /** Generate or refresh the tour. Every call is a model request, so it never retries. */
  generate: () =>
    mutationOptions({
      mutationKey: [...onboardingQueries.all(), "generate"] as const,
      mutationFn: (repoId: string) => api.post<OnboardingTourState>(`/repos/${repoId}/onboarding`),
      // The view shows the error inline; the global toast stays silent.
      meta: { inlineError: true },
      retry: false,
      onSuccess: (data, repoId, _result, context) => {
        context.client.setQueryData(onboardingQueries.detail(repoId).queryKey, data);
      },
    }),
};
