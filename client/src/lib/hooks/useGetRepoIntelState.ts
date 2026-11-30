import { useQuery } from "@tanstack/react-query";
import { repoIntelQueries } from "../queries/repoIntelQueries";

/** The repo-intel index state of a repo (no screen uses it yet). */
export const useGetRepoIntelState = (repoId: string | null) => useQuery(repoIntelQueries.state(repoId));
