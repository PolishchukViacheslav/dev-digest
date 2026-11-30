/* commentMutations — post an inline review comment (or a reply) to GitHub. */
import { mutationOptions } from "@tanstack/react-query";
import type { PrReviewComment } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { commentQueries } from "./commentQueries";

/** Body of POST /pulls/:id/comments: a new comment on a diff line, or a reply to a thread. */
export interface CreateCommentInput {
  path: string;
  line: number;
  side?: "LEFT" | "RIGHT";
  body: string;
  in_reply_to?: number;
}

export const commentMutations = {
  /** Post one comment; the PR's thread list refetches. */
  create: () =>
    mutationOptions({
      mutationFn: ({ prId, ...input }: CreateCommentInput & { prId: string }) =>
        api.post<PrReviewComment>(apiPath`/pulls/${prId}/comments`, input),
      onSuccess: (_comment, { prId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: commentQueries.byPr(prId).queryKey }),
    }),
};
