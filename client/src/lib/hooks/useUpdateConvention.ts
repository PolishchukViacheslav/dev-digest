import { useMutation } from "@tanstack/react-query";
import { conventionMutations } from "../queries/conventionMutations";

export const useUpdateConvention = (repoId: string) => useMutation(conventionMutations.update(repoId));
