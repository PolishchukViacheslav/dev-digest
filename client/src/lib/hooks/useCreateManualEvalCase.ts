import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

export const useCreateManualEvalCase = () => useMutation(evalMutations.createManualCase());
