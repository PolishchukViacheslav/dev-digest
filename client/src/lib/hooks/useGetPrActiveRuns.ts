import { useQuery } from "@tanstack/react-query";
import { runQueries } from "../queries/runQueries";

/** In-flight runs of a PR, from the server; polls until none is left. */
export const useGetPrActiveRuns = (prId: string | null) => useQuery(runQueries.activeByPr(prId));
