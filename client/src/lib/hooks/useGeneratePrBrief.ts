import { useMutation } from "@tanstack/react-query";
import { briefMutations } from "../queries/briefMutations";

export const useGeneratePrBrief = () => useMutation(briefMutations.generate());
