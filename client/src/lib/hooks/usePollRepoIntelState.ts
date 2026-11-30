import { useQuery } from "@tanstack/react-query";
import { repoIntelQueries } from "../queries/repoIntelQueries";

/** How often the index state is polled while a resync runs. */
const REPO_INTEL_POLL_MS = 1500;

/**
 * The repo-intel index state, polled so a running resync's result shows up. The caller stops
 * polling by switching to useGetRepoIntelState: the status enum is terminal-only, so completion
 * is detected by `lastIndexedSha`/`updatedAt` advancing, not by the status.
 */
export const usePollRepoIntelState = (repoId: string | null) =>
  useQuery({ ...repoIntelQueries.state(repoId), refetchInterval: REPO_INTEL_POLL_MS });
