import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

/** Run one saved case now (stored server-side, so its last outcome updates). */
export const useRunSavedEvalCase = () => useMutation(evalMutations.runSavedCase());
