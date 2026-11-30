import { useMutation } from "@tanstack/react-query";
import { reviewMutations } from "../queries/reviewMutations";

/** Accept or dismiss a finding. */
export const useFindingAction = () => useMutation(reviewMutations.findingAction());
