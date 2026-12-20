import { useMutation } from "@tanstack/react-query";
import { multiAgentMutations } from "../queries/multiAgentMutations";

export const useStartMultiAgentRun = () => useMutation(multiAgentMutations.start());
