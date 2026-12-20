import type { Agent, EvalRunSummary } from "@devdigest/shared";
import { DEFAULT_SKILL_TAB, SKILL_TABS, type SkillTab } from "./constants";

/** The tab named by `?tab=`, or the default one for a missing or unknown value. */
export function toSkillTab(raw: string | null | undefined): SkillTab {
  return SKILL_TABS.find((tab) => tab.key === raw)?.key ?? DEFAULT_SKILL_TAB;
}

/**
 * Agent a skill's evals run with when the user has not picked one: the agent of the skill's latest run
 * (runs arrive newest first) if it still exists, else the first enabled agent by name; null when there is none.
 * Same rule as the server's default (`defaultSkillAgent`), so the picker shows what a run would use.
 */
export function defaultRunAgentId(runs: EvalRunSummary[], agents: Agent[]): string | null {
  const latestAgentId = runs[0]?.agent_id;
  if (latestAgentId && agents.some((a) => a.id === latestAgentId)) return latestAgentId;
  const enabled = agents
    .filter((a) => a.enabled)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return enabled[0]?.id ?? null;
}
