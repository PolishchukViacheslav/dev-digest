/** Constants shared by the Skills routes (/skills and /skills/:id). */
import { SkillType } from "@devdigest/shared";

/** Every skill type, in the order the type selects list them. */
export const SKILL_TYPES = SkillType.options;

/** Type a new skill starts with. */
export const DEFAULT_SKILL_TYPE = "rubric" satisfies SkillType;

/** Longest skill name `SkillSlug` accepts. */
export const SKILL_NAME_MAX = 64;
