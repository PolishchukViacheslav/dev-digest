import { mutationOptions } from "@tanstack/react-query";
import type { PrIntentState } from "@devdigest/shared";
import { api } from "../api";
import { intentQueries } from "./intentQueries";

export const intentMutations = {
  derive: () =>
    mutationOptions({
      mutationKey: [...intentQueries.all(), "derive"] as const,
      mutationFn: (prId: string) => api.post<PrIntentState>(`/pulls/${prId}/intent`),
      onSuccess: (data, prId, _result, context) => {
        context.client.setQueryData(intentQueries.detail(prId).queryKey, data);
      },
    }),
};
