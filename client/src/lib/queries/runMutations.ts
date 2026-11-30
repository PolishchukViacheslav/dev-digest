/* runMutations — delete a run from a PR's history and cancel an in-flight run. */
import { mutationOptions } from "@tanstack/react-query";
import { api, apiPath } from "../api";
import { reviewQueries } from "./reviewQueries";
import { runQueries } from "./runQueries";

export const runMutations = {
  /** Delete one run (and its trace). The server also deletes the review it produced. */
  remove: () =>
    mutationOptions({
      mutationFn: ({ runId }: { prId: string; runId: string }) =>
        api.del<{ ok: boolean }>(apiPath`/runs/${runId}`),
      onSuccess: (_data, { prId }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: runQueries.byPr(prId).queryKey }),
          client.invalidateQueries({ queryKey: reviewQueries.byPr(prId).queryKey }),
        ]),
    }),

  /** Request cancellation of an in-flight run (it takes effect at the run's next step). */
  cancel: () =>
    mutationOptions({
      mutationFn: ({ runId }: { prId: string; runId: string }) =>
        api.post<{ ok: boolean }>(apiPath`/runs/${runId}/cancel`),
      onSuccess: (_data, { prId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: runQueries.activeByPr(prId).queryKey }),
    }),
};
