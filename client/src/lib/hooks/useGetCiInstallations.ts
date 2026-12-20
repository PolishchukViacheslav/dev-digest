import { useQuery } from "@tanstack/react-query";
import { ciQueries } from "../queries/ciQueries";

/** An agent's CI installations. A plain query: the CI tab renders its own skeleton and error state. */
export const useGetCiInstallations = (agentId: string) => useQuery(ciQueries.installations(agentId));
