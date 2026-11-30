import { useMutation } from "@tanstack/react-query";
import { reviewMutations } from "../queries/reviewMutations";

/** Start a review with every enabled agent or one agent. */
export const useRunReview = () => useMutation(reviewMutations.run());
