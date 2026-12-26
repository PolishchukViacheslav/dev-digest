import { useMutation } from "@tanstack/react-query";
import { memoryMutations } from "../queries/memoryMutations";

/** Saves an edit of one memory entry; a 422 `wide_scope_unconfirmed` is shown inline by the caller. */
export const useUpdateMemory = () => useMutation(memoryMutations.update());
