import { useMutation } from "@tanstack/react-query";
import { conventionMutations } from "../queries/conventionMutations";

export const useExtractConventions = (repoId: string) => useMutation(conventionMutations.extract(repoId));
