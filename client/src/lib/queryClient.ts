/* queryClient.ts — the app's QueryClient factory and its global error policy.
   Providers creates one per mount; tests create one per render (src/test/utils.tsx). */

import { type DefaultOptions, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";
import { notify } from "./toast";

declare module "@tanstack/react-query" {
  interface Register {
    /** `inlineError: true` = the caller shows the error inline (a form), so the global toast stays quiet. */
    mutationMeta: { inlineError?: boolean };
  }
}

/** How long fetched data counts as fresh before a remount or refocus refetches it. */
const DEFAULT_STALE_TIME_MS = 30_000;

/** Retries for a failed query (network errors and 5xx only; see retryOnce). */
const DEFAULT_QUERY_RETRIES = 1;

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

/** One retry for network errors and 5xx; none for 4xx, which won't change on a second try (a 404 stays a 404). */
function retryOnce(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < DEFAULT_QUERY_RETRIES;
}

export function createQueryClient(queryDefaults: DefaultOptions["queries"] = {}): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: retryOnce,
        staleTime: DEFAULT_STALE_TIME_MS,
        refetchOnWindowFocus: false,
        ...queryDefaults,
      },
    },
    // Global error surfacing. Mutations toast (they are user actions) unless the caller
    // shows the error inline. Queries only toast on network/5xx — expected 4xx like a
    // 404 "no tour yet" stay silent for inline empty states.
    queryCache: new QueryCache({
      onError: (err) => {
        const status = err instanceof ApiError ? err.status : 500;
        if (status === 0 || status >= 500) notify.error(errorMessage(err));
      },
    }),
    mutationCache: new MutationCache({
      onError: (err, _variables, _onMutateResult, mutation) => {
        if (mutation.meta?.inlineError) return;
        notify.error(errorMessage(err));
      },
    }),
  });
}
