/** Pure helpers shared by the agents routes (/agents and /agents/:id). */
import { AGENT_TABS, type AgentTab, DEFAULT_AGENT_TAB } from "./constants";

/** The tab named by `?tab=`, or the default one for a missing or unknown value. */
export function toAgentTab(raw: string | null | undefined): AgentTab {
  return AGENT_TABS.find((tab) => tab === raw) ?? DEFAULT_AGENT_TAB;
}
