import { useQuery } from "@tanstack/react-query";
import { commentQueries } from "../queries/commentQueries";

/** GitHub review comments of a PR, fetched live. */
export const useGetPrComments = (prId: string | null) => useQuery(commentQueries.byPr(prId));
