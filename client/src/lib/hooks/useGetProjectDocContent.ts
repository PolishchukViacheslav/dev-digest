import { useQuery } from "@tanstack/react-query";
import { projectContextQueries } from "@/lib/queries/projectContextQueries";

export const useGetProjectDocContent = (repoId: string, path: string) =>
  useQuery(projectContextQueries.content(repoId, path));
