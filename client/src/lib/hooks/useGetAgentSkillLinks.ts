import { useQuery } from "@tanstack/react-query";
import { skillQueries } from "../queries/skillQueries";

/** The skills linked to an agent (`order` = position in the prompt). */
export const useGetAgentSkillLinks = (agentId: string) => useQuery(skillQueries.agentLinks(agentId));
