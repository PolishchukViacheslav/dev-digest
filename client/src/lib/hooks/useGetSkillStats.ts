import { useQuery } from "@tanstack/react-query";
import { skillQueries } from "../queries/skillQueries";

export const useGetSkillStats = (skillId: string) => useQuery(skillQueries.stats(skillId));
