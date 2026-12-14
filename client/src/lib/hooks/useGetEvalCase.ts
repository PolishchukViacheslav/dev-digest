import { useQuery } from "@tanstack/react-query";
import { type EvalOwner, evalQueries } from "../queries/evalQueries";

/** One eval case with its frozen input (the case editor). */
export const useGetEvalCase = (owner: EvalOwner, caseId: string) =>
  useQuery(evalQueries.caseDetail(owner, caseId));
