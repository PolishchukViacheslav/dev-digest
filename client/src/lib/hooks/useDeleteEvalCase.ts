import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

/** Delete an agent's or a skill's case; stored runs keep their results. */
export const useDeleteEvalCase = () => useMutation(evalMutations.deleteCase());
