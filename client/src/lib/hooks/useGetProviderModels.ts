import { useQuery } from "@tanstack/react-query";
import type { Provider } from "@devdigest/shared";
import { providerQueries } from "../queries/providerQueries";

/** Live model list of a provider (idle while `provider` is null). */
export const useGetProviderModels = (provider: Provider | null) => useQuery(providerQueries.models(provider));
