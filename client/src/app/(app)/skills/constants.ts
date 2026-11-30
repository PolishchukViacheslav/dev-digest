/** Constants shared by the Skills routes (/skills and /skills/:id). */
import { SkillType } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Every skill type, in the order the type selects list them. */
export const SKILL_TYPES = SkillType.options;

/** Type a new skill starts with. */
export const DEFAULT_SKILL_TYPE = "rubric" satisfies SkillType;

/** Longest skill name `SkillSlug` accepts. */
export const SKILL_NAME_MAX = 64;

/** Skill Editor tabs, in display order. The active one lives in `?tab=`. */
export const SKILL_TABS = [
  { key: "config", icon: "Settings" },
  { key: "preview", icon: "Eye" },
  { key: "versions", icon: "History" },
  { key: "stats", icon: "BarChart" },
] as const satisfies readonly { key: string; icon: IconName }[];

export type SkillTab = (typeof SKILL_TABS)[number]["key"];

/** Tab a skill opens on (from the list, after creating or importing one, or for an unknown `?tab=`). */
export const DEFAULT_SKILL_TAB: SkillTab = "config";
