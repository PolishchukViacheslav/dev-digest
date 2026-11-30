/* settingsQueries — workspace settings (/settings) and which provider keys are configured
   (/settings/secrets-status). No 'use client': a server prefetch can import it too. */
import { queryOptions } from "@tanstack/react-query";
import type { SecretsStatus, Settings } from "@devdigest/shared";
import { api } from "../api";

/** Key status changes only when a key is tested or saved, which invalidates it. */
const SECRETS_STATUS_STALE_MS = 30_000;

export const settingsQueries = {
  all: () => ["settings"] as const,

  detail: () =>
    queryOptions({
      queryKey: [...settingsQueries.all(), "detail"] as const,
      queryFn: () => api.get<Settings>("/settings"),
    }),

  /** Which provider keys are configured (booleans only — never the values). */
  secretsStatus: () =>
    queryOptions({
      queryKey: [...settingsQueries.all(), "secrets-status"] as const,
      queryFn: () => api.get<SecretsStatus>("/settings/secrets-status"),
      staleTime: SECRETS_STATUS_STALE_MS,
    }),
};
