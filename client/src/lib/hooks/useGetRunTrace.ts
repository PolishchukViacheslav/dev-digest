import { useQuery } from "@tanstack/react-query";
import { runQueries } from "../queries/runQueries";

/** The saved trace of a run. Pass null while the run is still live: the trace doesn't exist yet. */
export const useGetRunTrace = (runId: string | null) => useQuery(runQueries.trace(runId));
