import { useQuery } from "@tanstack/react-query";
import { reviewQueries } from "../queries/reviewQueries";

/** Reviews and findings of a PR, newest first (idle while `prId` is null). */
export const useGetPrReviews = (prId: string | null) => useQuery(reviewQueries.byPr(prId));
