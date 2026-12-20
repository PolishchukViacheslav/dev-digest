/* memoryQueries — the Memory page's list. No 'use client': a server prefetch can import it too.
   Reads only: nothing here changes an entry or calls a model except the semantic ranking the
   server does for a search query. */
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { MemoryKind, MemoryList, MemoryScope } from "@devdigest/shared";
import { api } from "../api";

/** What the Memory page asks for. Empty `scope` / `kind` lists mean "every scope / kind". */
export interface MemoryFilters {
  scope: MemoryScope[];
  kind: MemoryKind[];
  /** Every scope / kind box is unticked: the list is empty (an empty list above means "all", so this is separate). */
  noScope: boolean;
  noKind: boolean;
  includeStale: boolean;
  includeArchived: boolean;
  q: string;
}

/** The API path of a list request; empty filters add no parameter. */
export function memoryListPath(f: MemoryFilters): string {
  const params = new URLSearchParams();
  if (f.scope.length > 0) params.set("scope", f.scope.join(","));
  if (f.kind.length > 0) params.set("kind", f.kind.join(","));
  if (f.includeStale) params.set("include_stale", "true");
  if (f.includeArchived) params.set("include_archived", "true");
  if (f.q.trim()) params.set("q", f.q.trim());
  const qs = params.toString();
  return qs ? `/memory?${qs}` : "/memory";
}

export const memoryQueries = {
  all: () => ["memory"] as const,

  lists: () => [...memoryQueries.all(), "list"] as const,

  /** Filtered entries with the per-scope and per-kind counts. The previous list stays on screen while a new filter loads. */
  list: (filters: MemoryFilters) =>
    queryOptions({
      queryKey: [...memoryQueries.lists(), filters] as const,
      queryFn: () => api.get<MemoryList>(memoryListPath(filters)),
      placeholderData: keepPreviousData,
    }),
};
