/* useSkillRunAgent — the agent a skill's eval runs use: the one picked in the Evals tab, else the default
   (latest run's agent, else the first enabled agent). Shared by the Evals tab picker and the header
   "Run on evals", so both start runs with the same agent. Reads cached queries only. */
"use client";

import { useAgents } from "@/lib/hooks/agents";
import { useGetOwnerEvalRuns } from "@/lib/hooks/useGetOwnerEvalRuns";
import { skillOwner } from "@/lib/queries/evalQueries";
import { defaultRunAgentId } from "./helpers";

export function useSkillRunAgent(skillId: string, pickedAgentId: string | null) {
  const agents = useAgents();
  const runs = useGetOwnerEvalRuns(skillOwner(skillId));
  const agentList = agents.data ?? [];
  const agentId =
    pickedAgentId && agentList.some((a) => a.id === pickedAgentId)
      ? pickedAgentId
      : defaultRunAgentId(runs.data?.runs ?? [], agentList);
  return { agentId, agents: agentList, agentsLoaded: agents.isSuccess };
}
