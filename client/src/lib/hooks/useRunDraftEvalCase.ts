import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

/** Run a case as typed in the editor; nothing is stored. */
export const useRunDraftEvalCase = () => useMutation(evalMutations.runDraftCase());
