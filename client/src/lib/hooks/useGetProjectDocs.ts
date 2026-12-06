import { useQuery } from "@tanstack/react-query";
import { projectContextQueries } from "@/lib/queries/projectContextQueries";

export const useGetProjectDocs = (repoId: string) => useQuery(projectContextQueries.list(repoId));
