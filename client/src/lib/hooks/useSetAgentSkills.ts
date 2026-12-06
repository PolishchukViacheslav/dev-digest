import { useMutation } from "@tanstack/react-query";
import { skillMutations } from "../queries/skillMutations";

/** Link, unlink and reorder an agent's skills (the whole ordered set per call). */
export const useSetAgentSkills = (agentId: string) => useMutation(skillMutations.setAgentSkills(agentId));
