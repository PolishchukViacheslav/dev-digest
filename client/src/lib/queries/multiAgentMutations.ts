/* multiAgentMutations — start a multi-agent run. Cache rules live here; UI reactions (toast, opening
   the drawer) go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type { ReviewRunResponse } from "@devdigest/shared";
import { api } from "../api";
import { multiAgentQueries } from "./multiAgentQueries";

export type StartMultiAgentRunInput = {
  prId: string;
  /** Agents to run (1–10 distinct ids). */
  agentIds: string[];
  /** Sync the PR's files first (`GET /pulls/:id`): a dashboard row has never opened the PR. */
  syncFirst?: boolean;
};

export const multiAgentMutations = {
  start: () =>
    mutationOptions({
      mutationFn: async ({ prId, agentIds, syncFirst }: StartMultiAgentRunInput) => {
        if (syncFirst) await api.get(`/pulls/${encodeURIComponent(prId)}`);
        return api.post<ReviewRunResponse>(`/pulls/${encodeURIComponent(prId)}/review`, { agentIds });
      },
      onSuccess: (_data, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: multiAgentQueries.all() }),
    }),
};
