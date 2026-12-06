import { useQuery } from "@tanstack/react-query";
import { conventionQueries } from "../queries/conventionQueries";

/** Skill draft from all accepted conventions, or from the ticked subset (`ids`). */
export const useGetConventionSkillDraft = (repoId: string, ids?: string[]) =>
  useQuery(conventionQueries.skillDraft(repoId, ids));
