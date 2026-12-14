import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

/** "Run all evals" of an agent or a skill. */
export const useStartOwnerEvalRun = () => useMutation(evalMutations.startOwnerRun());
