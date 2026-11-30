import { useQuery } from "@tanstack/react-query";
import { contextQueries } from "../queries/contextQueries";

/** Project context files of a repo (A3; no screen uses it yet). */
export const useGetContextFiles = (repoId: string | null) => useQuery(contextQueries.files(repoId));
