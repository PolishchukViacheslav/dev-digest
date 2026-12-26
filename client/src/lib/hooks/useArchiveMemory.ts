import { useMutation } from "@tanstack/react-query";
import { memoryMutations } from "../queries/memoryMutations";

/** Deletes (archives) one memory entry; Restore brings it back. */
export const useArchiveMemory = () => useMutation(memoryMutations.archive());
