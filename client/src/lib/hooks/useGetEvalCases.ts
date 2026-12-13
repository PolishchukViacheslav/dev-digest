import { useQuery } from "@tanstack/react-query";
import { evalQueries } from "../queries/evalQueries";

/** An agent's eval cases; `latestFinishedRunId` refreshes their outcomes when a run finishes. */
export const useGetEvalCases = (agentId: string, latestFinishedRunId: string | null) =>
  useQuery(evalQueries.cases(agentId, latestFinishedRunId));
