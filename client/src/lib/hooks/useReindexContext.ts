import { useMutation } from "@tanstack/react-query";
import { contextMutations } from "../queries/contextMutations";

/** Re-index a repo's project context (A3; no screen uses it yet). */
export const useReindexContext = () => useMutation(contextMutations.reindex());
