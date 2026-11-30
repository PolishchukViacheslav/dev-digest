import { useMutation } from "@tanstack/react-query";
import { runMutations } from "../queries/runMutations";

/** Delete a run from a PR's history (with its trace and the review it produced). */
export const useDeleteRun = () => useMutation(runMutations.remove());
