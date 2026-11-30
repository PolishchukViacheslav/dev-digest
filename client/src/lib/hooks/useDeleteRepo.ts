import { useMutation } from "@tanstack/react-query";
import { repoMutations } from "../queries/repoMutations";

export const useDeleteRepo = () => useMutation(repoMutations.remove());
