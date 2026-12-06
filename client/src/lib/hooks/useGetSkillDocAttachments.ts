import { useQuery } from "@tanstack/react-query";
import { docAttachmentQueries } from "../queries/docAttachmentQueries";

/** The repository documents attached to a skill, in attach order. */
export const useGetSkillDocAttachments = (skillId: string) => useQuery(docAttachmentQueries.skill(skillId));
