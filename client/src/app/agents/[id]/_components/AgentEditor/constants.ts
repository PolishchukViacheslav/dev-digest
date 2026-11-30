import type { IconName } from "@devdigest/ui";
import type { AgentTab } from "../../../constants";

/** Label key (under the `agents` namespace) and icon per editor tab. Later milestones add the rest
 *  (evals, stats, CI). */
export const TAB_META = {
  config: { labelKey: "editor.tabs.config", icon: "Settings" },
  skills: { labelKey: "editor.tabs.skills", icon: "Sparkles" },
} as const satisfies Record<AgentTab, { labelKey: string; icon: IconName }>;
