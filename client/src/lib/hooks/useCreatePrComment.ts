import { useMutation } from "@tanstack/react-query";
import { commentMutations } from "../queries/commentMutations";

/** Post an inline comment (or a reply) to GitHub. */
export const useCreatePrComment = () => useMutation(commentMutations.create());
