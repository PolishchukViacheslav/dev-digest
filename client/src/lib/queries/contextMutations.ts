/* contextMutations — re-index a repo's project context (A3, not wired to a screen yet). */
import { mutationOptions } from "@tanstack/react-query";
import type { IndexStatus } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { contextQueries } from "./contextQueries";

export const contextMutations = {
  reindex: () =>
    mutationOptions({
      mutationFn: ({ repoId }: { repoId: string }) =>
        api.post<IndexStatus>(apiPath`/repos/${repoId}/context/reindex`),
      onSuccess: (_status, { repoId }, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: contextQueries.files(repoId).queryKey }),
    }),
};
