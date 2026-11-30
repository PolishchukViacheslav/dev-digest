import { useQuery } from "@tanstack/react-query";
import { pullQueries } from "../queries/pullQueries";

/** A repo's pull requests, re-synced every minute (idle while `repoId` is null). */
export const useGetPulls = (repoId: string | null) => useQuery(pullQueries.list(repoId));
