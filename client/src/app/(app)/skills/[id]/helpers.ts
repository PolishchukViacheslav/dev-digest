import { DEFAULT_SKILL_TAB, SKILL_TABS, type SkillTab } from "../constants";

/** The tab named by `?tab=`, or the default one for a missing or unknown value. */
export function toSkillTab(raw: string | null | undefined): SkillTab {
  return SKILL_TABS.find((tab) => tab.key === raw)?.key ?? DEFAULT_SKILL_TAB;
}
