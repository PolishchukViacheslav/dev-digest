import { useQuery } from "@tanstack/react-query";
import { pullQueries } from "../queries/pullQueries";

/** One PR with its files and commits (idle while `prId` is null). */
export const useGetPullDetail = (prId: string | null) => useQuery(pullQueries.detail(prId));
