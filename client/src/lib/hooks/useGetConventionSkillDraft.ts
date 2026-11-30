import { useQuery } from "@tanstack/react-query";
import { conventionQueries } from "../queries/conventionQueries";

/** Skill draft from the accepted conventions; the modal that calls it mounts only while open. */
export const useGetConventionSkillDraft = (repoId: string) => useQuery(conventionQueries.skillDraft(repoId));
