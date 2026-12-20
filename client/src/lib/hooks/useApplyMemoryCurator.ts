import { useMutation } from "@tanstack/react-query";
import { memoryMutations } from "../queries/memoryMutations";

/** Applies the selected curator proposals; a 409 `memory_changed` is shown inline by the caller. */
export const useApplyMemoryCurator = () => useMutation(memoryMutations.curatorApply());
