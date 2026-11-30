import { useMutation } from "@tanstack/react-query";
import { agentMutations } from "../queries/agentMutations";

export const useCreateAgent = () => useMutation(agentMutations.create());
