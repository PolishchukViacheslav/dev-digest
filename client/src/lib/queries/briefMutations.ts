import { mutationOptions } from "@tanstack/react-query";
import type { PrBriefState } from "@devdigest/shared";
import { api } from "../api";
import { blastQueries } from "./blastQueries";
import { briefQueries } from "./briefQueries";
import { intentQueries } from "./intentQueries";

export const briefMutations = {
  /** Generate or refresh the brief. Every call is a model request, so it never retries. */
  generate: () =>
    mutationOptions({
      mutationKey: [...briefQueries.all(), "generate"] as const,
      mutationFn: (prId: string) => api.post<PrBriefState>(`/pulls/${prId}/brief`),
      // The section shows the error inline; the global toast stays silent.
      meta: { inlineError: true },
      retry: false,
      onSuccess: (data, prId, _result, context) => {
        context.client.setQueryData(briefQueries.detail(prId).queryKey, data);
        // Generating also (re)derives the intent and reads the blast radius for the new commit.
        context.client.invalidateQueries({ queryKey: intentQueries.all() });
        context.client.invalidateQueries({ queryKey: blastQueries.all() });
      },
    }),
};
