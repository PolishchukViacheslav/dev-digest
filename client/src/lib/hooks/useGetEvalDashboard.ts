import { useQuery } from "@tanstack/react-query";
import { evalQueries } from "../queries/evalQueries";

/** Every agent's latest run and trend; refetches every 2 s while a run is running. */
export const useGetEvalDashboard = () => useQuery(evalQueries.dashboard());
