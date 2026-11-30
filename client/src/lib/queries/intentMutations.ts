import { mutationOptions } from "@tanstack/react-query";
import type { PrIntentState } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { intentQueries } from "./intentQueries";

export const intentMutations = {
  derive: () =>
    mutationOptions({
      mutationKey: [...intentQueries.all(), "derive"] as const,
      mutationFn: ({ prId }: { prId: string }) => api.post<PrIntentState>(apiPath`/pulls/${prId}/intent`),
      onSuccess: (data, { prId }, _result, context) => {
        context.client.setQueryData(intentQueries.detail(prId).queryKey, data);
      },
    }),
};
