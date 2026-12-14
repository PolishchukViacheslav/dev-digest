import { useQuery } from "@tanstack/react-query";
import { evalQueries } from "../queries/evalQueries";

/** Draft eval case for a triaged finding (stores nothing). */
export const useGetEvalCasePreview = (findingId: string) => useQuery(evalQueries.preview(findingId));
