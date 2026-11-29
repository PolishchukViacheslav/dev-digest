import type { IconName } from "@devdigest/ui";

/** Skill Editor tabs, in display order. The active one lives in `?tab=`. */
export const SKILL_TABS = [
  { key: "config", icon: "Settings" },
  { key: "preview", icon: "Eye" },
  { key: "versions", icon: "History" },
  { key: "stats", icon: "BarChart" },
] as const satisfies readonly { key: string; icon: IconName }[];

export type SkillTab = (typeof SKILL_TABS)[number]["key"];

export const DEFAULT_SKILL_TAB: SkillTab = "config";
