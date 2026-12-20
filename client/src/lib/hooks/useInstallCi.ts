import { useMutation } from "@tanstack/react-query";
import { ciMutations } from "../queries/ciMutations";

export const useInstallCi = () => useMutation(ciMutations.install());
