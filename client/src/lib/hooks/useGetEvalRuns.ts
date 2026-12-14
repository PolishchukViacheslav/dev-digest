import { useQuery } from "@tanstack/react-query";
import { evalQueries } from "../queries/evalQueries";

/** An agent's runs, newest first; refetches every 2 s while one is running. */
export const useGetEvalRuns = (agentId: string) => useQuery(evalQueries.runs(agentId));
