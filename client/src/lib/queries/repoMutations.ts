/* repoMutations — add, re-sync and remove a repository. Cache rules live here; UI reactions
   (navigation) go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type { Repo } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { pullQueries } from "./pullQueries";
import { repoQueries } from "./repoQueries";

export const repoMutations = {
  add: () =>
    mutationOptions({
      // The add-repository form shows the failure inline; skip the global error toast.
      meta: { inlineError: true },
      mutationFn: ({ url }: { url: string }) => api.post<Repo>("/repos", { url }),
      onSuccess: (_repo, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: repoQueries.lists() }),
    }),

  /** Re-sync a repo's PRs from GitHub: the repo list and that repo's PR list refetch. */
  refresh: () =>
    mutationOptions({
      mutationFn: ({ repoId }: { repoId: string }) => api.post<Repo>(apiPath`/repos/${repoId}/refresh`),
      onSuccess: (_repo, { repoId }, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: repoQueries.lists() }),
          client.invalidateQueries({ queryKey: pullQueries.list(repoId).queryKey }),
        ]),
    }),

  remove: () =>
    mutationOptions({
      mutationFn: ({ repoId }: { repoId: string }) => api.del<{ deleted: string }>(apiPath`/repos/${repoId}`),
      onSuccess: (_data, _vars, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: repoQueries.lists() }),
    }),
};
