import { useQuery } from "@tanstack/react-query";
import { agentQueries } from "../queries/agentQueries";

export const useGetAgents = () => useQuery(agentQueries.list());
