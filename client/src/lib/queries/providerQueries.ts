/* providerQueries — the live model list of an LLM provider (/providers/:p/models), used by
   the agent editor and the Feature Models settings. */
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { ModelInfo, Provider } from "@devdigest/shared";
import { api, apiPath } from "../api";

/** Provider model lists (and prices) change rarely. */
const MODELS_STALE_MS = 5 * 60_000;

export const providerQueries = {
  all: () => ["providers"] as const,

  /** Every provider's model list: a saved key invalidates them all. */
  modelLists: () => [...providerQueries.all(), "models"] as const,
  models: (provider: Provider | null) =>
    queryOptions({
      queryKey: [...providerQueries.modelLists(), provider] as const,
      queryFn: provider ? () => api.get<ModelInfo[]>(apiPath`/providers/${provider}/models`) : skipToken,
      staleTime: MODELS_STALE_MS,
    }),
};
