/* settingsMutations — save settings and test (and save) a provider key. Cache rules live
   here; UI reactions go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type { ConnTestProvider, ConnTestResult, Settings, SettingsUpdate } from "@devdigest/shared";
import { api } from "../api";
import { providerQueries } from "./providerQueries";
import { settingsQueries } from "./settingsQueries";

/** Body of POST /settings/test-connection: a typed key, or none to test the stored one. */
export interface TestConnectionInput {
  provider: ConnTestProvider;
  key?: string;
}

export const settingsMutations = {
  update: () => {
    const settingsKey = settingsQueries.detail().queryKey;
    const mutationKey = [...settingsQueries.all(), "update"] as const;
    return mutationOptions({
      mutationKey,
      // PUTs replace whole fields (e.g. the full feature_models map), so run them one at a
      // time, in the order the user made the changes.
      scope: { id: mutationKey.join(":") },
      mutationFn: (patch: SettingsUpdate) => api.put<Settings>("/settings", patch),
      // Optimistic: the next change (made before this PUT returns) is built from the
      // updated settings instead of the stale ones, so it can't drop this change.
      onMutate: async (patch, { client }) => {
        await client.cancelQueries({ queryKey: settingsKey });
        const previous = client.getQueryData(settingsKey);
        if (previous) client.setQueryData(settingsKey, { ...previous, ...patch });
        return { previous };
      },
      onError: (_err, _patch, onMutateResult, { client }) => {
        if (onMutateResult?.previous) client.setQueryData(settingsKey, onMutateResult.previous);
      },
      // While a later change is still queued, keep its optimistic value on screen; the
      // last PUT's response (which carries every change) replaces the cache.
      // (A queued mutation's onMutate runs before this one settles — see client/INSIGHTS.md.)
      onSuccess: (data, _patch, _onMutateResult, { client }) => {
        if (client.isMutating({ mutationKey }) <= 1) client.setQueryData(settingsKey, data);
      },
    });
  },

  testConnection: () =>
    mutationOptions({
      // The key row shows the failure inline; skip the global error toast.
      meta: { inlineError: true },
      mutationFn: (input: TestConnectionInput) => api.post<ConnTestResult>("/settings/test-connection", input),
      // Saving/validating a provider key can change which models resolve: drop the cached
      // (possibly empty) model lists of every provider so the pickers refetch, and refresh
      // the "Configured / Not set" key-status badges.
      onSuccess: (res, _input, _onMutateResult, { client }) => {
        if (!res.ok) return;
        return Promise.all([
          client.invalidateQueries({ queryKey: providerQueries.modelLists() }),
          client.invalidateQueries({ queryKey: settingsQueries.secretsStatus().queryKey }),
        ]);
      },
    }),
};
