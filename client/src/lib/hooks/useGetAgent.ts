import { useQuery } from "@tanstack/react-query";
import { agentQueries } from "../queries/agentQueries";

export const useGetAgent = (agentId: string) => useQuery(agentQueries.detail(agentId));
