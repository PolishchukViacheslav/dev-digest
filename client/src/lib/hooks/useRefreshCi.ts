import { useMutation } from "@tanstack/react-query";
import { ciMutations } from "../queries/ciMutations";

export const useRefreshCi = () => useMutation(ciMutations.refresh());
