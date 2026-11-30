/* repoQueries — the imported repositories (/repos). */
import { queryOptions } from "@tanstack/react-query";
import type { Repo } from "@devdigest/shared";
import { api } from "../api";

export const repoQueries = {
  all: () => ["repos"] as const,

  lists: () => [...repoQueries.all(), "list"] as const,
  list: () =>
    queryOptions({
      queryKey: repoQueries.lists(),
      queryFn: () => api.get<Repo[]>("/repos"),
    }),
};
