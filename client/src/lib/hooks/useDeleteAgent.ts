import { useMutation } from "@tanstack/react-query";
import { agentMutations } from "../queries/agentMutations";

export const useDeleteAgent = () => useMutation(agentMutations.remove());
