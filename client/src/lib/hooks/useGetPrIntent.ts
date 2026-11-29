import { useQuery } from "@tanstack/react-query";
import { intentQueries } from "../queries/intentQueries";

export const useGetPrIntent = (prId: string) => useQuery(intentQueries.detail(prId));
