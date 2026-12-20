/* findingMutations — Learn: save a memory entry from an accepted or dismissed finding. Accept and
   Dismiss stay in hooks/reviews.ts (`useFindingAction`). The reviewer sees the answer (created or
   existing, or the 422 reason) inside the Learn dialog, so the global error toast stays quiet. */
import { mutationOptions } from "@tanstack/react-query";
import type { LearnRequest, LearnResponse } from "@devdigest/shared";
import { api } from "../api";
import { memoryQueries } from "./memoryQueries";

export type LearnFindingInput = {
  findingId: string;
  body: LearnRequest;
};

export const findingMutations = {
  learn: () =>
    mutationOptions({
      meta: { inlineError: true },
      mutationFn: ({ findingId, body }: LearnFindingInput) =>
        api.post<LearnResponse>(`/findings/${encodeURIComponent(findingId)}/learn`, body),
      // Cache work lives here, not in mutate() callbacks: the dialog can unmount while the request runs.
      onSuccess: (_data, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: memoryQueries.all() }),
    }),
};
