import { useMutation } from "@tanstack/react-query";
import { docAttachmentMutations } from "../queries/docAttachmentMutations";

/** Attach, detach and reorder an agent's documents (the whole ordered list per call). */
export const useSetAgentDocAttachments = (agentId: string) =>
  useMutation(docAttachmentMutations.setAgent(agentId));
