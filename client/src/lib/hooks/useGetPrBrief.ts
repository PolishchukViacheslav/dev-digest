import { useQuery } from "@tanstack/react-query";
import { briefQueries } from "../queries/briefQueries";

export const useGetPrBrief = (prId: string) => useQuery(briefQueries.detail(prId));
