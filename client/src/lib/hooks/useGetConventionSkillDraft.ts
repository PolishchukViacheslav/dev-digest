import { useQuery } from "@tanstack/react-query";
import { conventionQueries } from "../queries/conventionQueries";

/** Skill draft from the accepted conventions (or the `ids` subset); fetched only while the modal is open. */
export const useGetConventionSkillDraft = (repoId: string, ids: string[], enabled: boolean) =>
  useQuery({ ...conventionQueries.skillDraft(repoId, ids), enabled });
