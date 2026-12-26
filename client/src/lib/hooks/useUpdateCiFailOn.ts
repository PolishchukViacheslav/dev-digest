import { useMutation } from "@tanstack/react-query";
import { ciMutations } from "../queries/ciMutations";

/** Saves an agent's "Fail CI on" (`ci_fail_on`) at once. */
export const useUpdateCiFailOn = () => useMutation(ciMutations.setFailOn());
