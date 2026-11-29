import { useQuery } from "@tanstack/react-query";
import { conventionQueries } from "../queries/conventionQueries";

/** Convention candidates of a repo + when it was last scanned. */
export const useGetConventions = (repoId: string) => useQuery(conventionQueries.list(repoId));
