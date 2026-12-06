import { useQuery } from "@tanstack/react-query";
import { smartDiffQueries } from "@/lib/queries/smartDiffQueries";

export const useGetSmartDiff = (prId: string) => useQuery(smartDiffQueries.detail(prId));
