/** Pure helpers shared by the Skills routes (/skills and /skills/:id). */
import { type Skill, SkillSlug } from "@devdigest/shared";
import { SKILL_NAME_MAX } from "./constants";

/** Whether `name` is a valid skill name: a slug (lowercase letters, digits, single dashes). */
export function isValidSkillName(name: string): boolean {
  return SkillSlug.safeParse(name).success;
}

/** Best-effort slug from free text ("PR Quality Rubric" → "pr-quality-rubric"), e.g. an imported title. */
export function toSkillSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SKILL_NAME_MAX)
    .replace(/-+$/, "");
}

/** Case-insensitive filter over a skill's name and description. */
export function filterSkills(skills: Skill[], search: string): Skill[] {
  const q = search.trim().toLowerCase();
  if (!q) return skills;
  return skills.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(q));
}
