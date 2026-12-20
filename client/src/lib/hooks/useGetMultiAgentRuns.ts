import { useQuery } from "@tanstack/react-query";
import { multiAgentQueries } from "../queries/multiAgentQueries";

/** The most recent multi-agent runs, newest first. */
export const useGetMultiAgentRuns = () => useQuery(multiAgentQueries.recent());
