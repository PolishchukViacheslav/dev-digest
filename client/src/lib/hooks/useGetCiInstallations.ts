import { useSuspenseQuery } from "@tanstack/react-query";
import { ciQueries } from "../queries/ciQueries";

export const useGetCiInstallations = (agentId: string) => useSuspenseQuery(ciQueries.installations(agentId));
