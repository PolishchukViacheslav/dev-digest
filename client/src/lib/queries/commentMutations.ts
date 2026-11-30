/* commentMutations — post an inline review comment (or a reply) to GitHub. */
import { mutationOptions } from "@tanstack/react-query";
import type { PrCommentInput, PrReviewComment } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { commentQueries } from "./commentQueries";

export const commentMutations = {
  /** Post one comment (a new one on a diff line, or a reply to a thread); the PR's thread list refetches. */
  create: () =>
    mutationOptions({
      mutationFn: ({ prId, ...input }: PrCommentInput & { prId: string }) =>
        api.post<PrReviewComment>(apiPath`/pulls/${prId}/comments`, input),
      onSuccess: (_comment, { prId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: commentQueries.byPr(prId).queryKey }),
    }),
};
