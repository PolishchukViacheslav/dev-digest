import { useQuery } from "@tanstack/react-query";
import { type EvalOwner, evalQueries } from "../queries/evalQueries";

/** An agent's or a skill's eval cases; `latestFinishedRunId` refreshes their outcomes when a run finishes. */
export const useGetOwnerEvalCases = (owner: EvalOwner, latestFinishedRunId: string | null) =>
  useQuery(evalQueries.ownerCases(owner, latestFinishedRunId));
