import { useMutation } from "@tanstack/react-query";
import { memoryMutations } from "../queries/memoryMutations";

/** Returns an archived memory entry, unchanged, to active. */
export const useRestoreMemory = () => useMutation(memoryMutations.restore());
