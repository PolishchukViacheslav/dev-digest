import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ProjectDocContent, ProjectDocList } from "@devdigest/shared";

/** Repository documents (`GET /repos/:id/context-docs`): re-read from the clone on every fetch. */
export const projectContextQueries = {
  all: () => ["project-context"] as const,
  lists: () => [...projectContextQueries.all(), "list"] as const,
  list: (repoId: string) =>
    queryOptions({
      queryKey: [...projectContextQueries.lists(), repoId] as const,
      queryFn: () => api.get<ProjectDocList>(`/repos/${repoId}/context-docs`),
    }),
  contents: () => [...projectContextQueries.all(), "content"] as const,
  /** One document's text; the request fails with a 404 `ApiError` once the file is gone from the clone. */
  content: (repoId: string, path: string) =>
    queryOptions({
      queryKey: [...projectContextQueries.contents(), repoId, path] as const,
      queryFn: () =>
        api.get<ProjectDocContent>(`/repos/${repoId}/context-docs/content?path=${encodeURIComponent(path)}`),
    }),
};
