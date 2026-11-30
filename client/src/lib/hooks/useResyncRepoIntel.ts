import { useMutation } from "@tanstack/react-query";
import { repoIntelMutations } from "../queries/repoIntelMutations";

/** Fetch the latest from origin and re-index incrementally (no screen uses it yet). */
export const useResyncRepoIntel = () => useMutation(repoIntelMutations.resync());
