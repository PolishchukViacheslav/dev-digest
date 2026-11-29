import { useQuery } from "@tanstack/react-query";
import { skillQueries } from "../queries/skillQueries";

/** A skill's version history, newest first. */
export const useGetSkillVersions = (skillId: string) => useQuery(skillQueries.versions(skillId));
