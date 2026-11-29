import { useQuery } from "@tanstack/react-query";
import { skillQueries } from "../queries/skillQueries";

export const useGetSkill = (skillId: string) => useQuery(skillQueries.detail(skillId));
