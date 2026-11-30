import { useMutation } from "@tanstack/react-query";
import { reviewMutations } from "../queries/reviewMutations";

/** Delete a review run and its findings. */
export const useDeleteReview = () => useMutation(reviewMutations.remove());
