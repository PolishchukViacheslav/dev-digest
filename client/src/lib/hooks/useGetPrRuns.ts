import { useQuery } from "@tanstack/react-query";
import { runQueries } from "../queries/runQueries";

/** Every run of a PR (the timeline); polls while one is running. */
export const useGetPrRuns = (prId: string | null) => useQuery(runQueries.byPr(prId));
