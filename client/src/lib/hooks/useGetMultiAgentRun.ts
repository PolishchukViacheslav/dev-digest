import { useQuery } from "@tanstack/react-query";
import { multiAgentQueries } from "../queries/multiAgentQueries";

/** One multi-agent run; refetches every 1.5 s while it is running. */
export const useGetMultiAgentRun = (runId: string | null | undefined) => useQuery(multiAgentQueries.detail(runId));
