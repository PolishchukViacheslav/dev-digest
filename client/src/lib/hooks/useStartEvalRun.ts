import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

export const useStartEvalRun = () => useMutation(evalMutations.startRun());
