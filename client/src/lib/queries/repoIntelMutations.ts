/* repoIntelMutations — POST /repos/:id/resync: fetch the latest from origin and re-index
   incrementally (202). Not a destructive re-clone. Not wired to a screen yet. */
import { mutationOptions } from "@tanstack/react-query";
import { api, apiPath } from "../api";
import { repoIntelQueries } from "./repoIntelQueries";

export const repoIntelMutations = {
  resync: () =>
    mutationOptions({
      mutationFn: ({ repoId }: { repoId: string }) =>
        api.post<{ status: string }>(apiPath`/repos/${repoId}/resync`),
      onSuccess: (_res, { repoId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: repoIntelQueries.state(repoId).queryKey }),
    }),
};
