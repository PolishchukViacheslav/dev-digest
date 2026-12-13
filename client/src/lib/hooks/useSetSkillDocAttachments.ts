import { useMutation } from "@tanstack/react-query";
import { docAttachmentMutations } from "../queries/docAttachmentMutations";

/** Attach, detach and reorder a skill's documents (the whole ordered list per call). */
export const useSetSkillDocAttachments = (skillId: string) =>
  useMutation(docAttachmentMutations.setSkill(skillId));
