import { useMutation } from "@tanstack/react-query";
import { evalMutations } from "../queries/evalMutations";

/** Run the "Turn into eval case" draft of a finding; nothing is stored. */
export const useRunFindingEvalDraft = () => useMutation(evalMutations.runFindingDraft());
