import { useMutation } from "@tanstack/react-query";
import { conventionMutations } from "../queries/conventionMutations";

export const useCreateConventionSkill = (repoId: string) =>
  useMutation(conventionMutations.createSkill(repoId));
