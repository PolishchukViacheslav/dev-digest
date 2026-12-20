import { useQuery } from "@tanstack/react-query";
import { type EvalOwner, evalQueries } from "../queries/evalQueries";

/** An agent's or a skill's suite runs, newest first; refetches every 2 s while one is running. */
export const useGetOwnerEvalRuns = (owner: EvalOwner) => useQuery(evalQueries.ownerRuns(owner));
