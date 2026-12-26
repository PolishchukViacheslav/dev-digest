import { useMutation } from "@tanstack/react-query";
import { findingMutations } from "../queries/findingMutations";

/** Save a memory entry from an accepted or dismissed finding (`POST /findings/:id/learn`). */
export const useLearnFinding = () => useMutation(findingMutations.learn());
