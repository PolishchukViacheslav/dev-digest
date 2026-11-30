import { useMutation } from "@tanstack/react-query";
import { repoMutations } from "../queries/repoMutations";

/** Import a repository by URL; the failure is shown inline by the form. */
export const useAddRepo = () => useMutation(repoMutations.add());
