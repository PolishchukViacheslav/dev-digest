import { useQuery } from "@tanstack/react-query";
import { skillQueries } from "../queries/skillQueries";

/** Every skill in the workspace. */
export const useGetSkills = () => useQuery(skillQueries.list());
