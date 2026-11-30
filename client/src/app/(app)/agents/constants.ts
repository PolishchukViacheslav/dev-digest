/** Constants shared by the agents routes (/agents and /agents/:id). */
import { Provider } from "@devdigest/shared";

/** Providers an agent can run on, in the order the selects list them. */
export const PROVIDER_OPTIONS = Provider.options;

/** The Agent Editor's tabs; the active one lives in `?tab=`. */
export const AGENT_TABS = ["config", "skills"] as const;
export type AgentTab = (typeof AGENT_TABS)[number];

/** Tab an agent opens on (from the list, after creating one, or for an unknown `?tab=`). */
export const DEFAULT_AGENT_TAB: AgentTab = "config";
