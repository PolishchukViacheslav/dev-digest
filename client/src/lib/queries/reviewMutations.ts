/* reviewMutations — start a review, delete a review run, accept/dismiss a finding.
   Cache rules live here; UI reactions go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type { FindingActionKind, FindingRecord, ReviewRunResponse } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { reviewQueries } from "./reviewQueries";
import { runQueries } from "./runQueries";

/** Run every enabled agent (`all`) or one agent on a PR. */
export interface RunReviewInput {
  prId: string;
  agentId?: string;
  all?: boolean;
}

export const reviewMutations = {
  run: () =>
    mutationOptions({
      mutationFn: ({ prId, agentId, all }: RunReviewInput) =>
        api.post<ReviewRunResponse>(apiPath`/pulls/${prId}/review`, {
          ...(agentId ? { agentId } : {}),
          ...(all ? { all } : {}),
        }),
      // The new runs show up in the active list (live log) and the timeline at once.
      onSuccess: (_res, { prId }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: runQueries.byPrAll(prId) }),
          client.invalidateQueries({ queryKey: reviewQueries.byPr(prId).queryKey }),
        ]),
    }),

  /** Delete a whole review run (one agent's pass) and its findings. */
  remove: () =>
    mutationOptions({
      mutationFn: ({ reviewId }: { prId: string; reviewId: string }) =>
        api.del<{ ok: boolean }>(apiPath`/reviews/${reviewId}`),
      onSuccess: (_data, { prId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: reviewQueries.byPr(prId).queryKey }),
    }),

  findingAction: () =>
    mutationOptions({
      mutationFn: ({
        findingId,
        action,
        reply,
      }: {
        prId: string;
        findingId: string;
        action: FindingActionKind;
        reply?: string;
      }) =>
        api.post<{ finding: FindingRecord; memoryId?: string }>(
          apiPath`/findings/${findingId}/${action}`,
          reply ? { reply } : undefined,
        ),
      onSuccess: (_data, { prId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: reviewQueries.byPr(prId).queryKey }),
    }),
};
