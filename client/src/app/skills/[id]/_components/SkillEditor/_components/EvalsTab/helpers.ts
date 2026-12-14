import type { Agent, EvalRunSummary } from "@devdigest/shared";

/**
 * Agent a skill's evals run with when the user has not picked one: the agent of the skill's latest run
 * (runs arrive newest first) if it still exists, else the first enabled agent; null when there is none.
 * Same rule as the server's default, so the picker shows what a run would use.
 */
export function defaultRunAgentId(runs: EvalRunSummary[], agents: Agent[]): string | null {
  const latestAgentId = runs[0]?.agent_id;
  if (latestAgentId && agents.some((a) => a.id === latestAgentId)) return latestAgentId;
  return agents.find((a) => a.enabled)?.id ?? null;
}
