import { useQuery } from "@tanstack/react-query";
import { blastQueries } from "@/lib/queries/blastQueries";

export const useGetBlastRadius = (prId: string) => useQuery(blastQueries.detail(prId));
