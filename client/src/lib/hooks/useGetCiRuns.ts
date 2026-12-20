import { useSuspenseQuery } from "@tanstack/react-query";
import { ciQueries } from "../queries/ciQueries";

export const useGetCiRuns = (filters?: {
  days?: number;
  agent?: string;
  repo?: string;
  status?: string;
  source?: string;
  limit?: number;
}) => useSuspenseQuery(ciQueries.runs(filters));
