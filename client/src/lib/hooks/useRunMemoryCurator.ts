import { useMutation } from "@tanstack/react-query";
import { memoryMutations } from "../queries/memoryMutations";

/** Runs the curator as a dry run: the report of proposals, with no entry changed. */
export const useRunMemoryCurator = () => useMutation(memoryMutations.curatorDryRun());
