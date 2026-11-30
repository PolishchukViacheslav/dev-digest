import { useMutation } from "@tanstack/react-query";
import { repoMutations } from "../queries/repoMutations";

/** Re-sync a repository's pull requests from GitHub. */
export const useRefreshRepo = () => useMutation(repoMutations.refresh());
