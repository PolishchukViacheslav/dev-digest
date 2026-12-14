import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

/** Edit an agent's or a skill's case (name, expectation, and the input of a case not built from a finding). */
export const useUpdateEvalCase = () => useMutation(evalMutations.updateCase());
