import { useQuery } from "@tanstack/react-query";
import { ciQueries, type CiRunsFilter } from "../queries/ciQueries";

/** Ingested CI runs, newest first. A plain query: callers render their own skeleton and error state. */
export const useGetCiRuns = (filter: CiRunsFilter = {}) => useQuery(ciQueries.runs(filter));
