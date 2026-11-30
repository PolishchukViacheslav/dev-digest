import { useMutation } from "@tanstack/react-query";
import { runMutations } from "../queries/runMutations";

/** Request cancellation of an in-flight run. */
export const useCancelRun = () => useMutation(runMutations.cancel());
