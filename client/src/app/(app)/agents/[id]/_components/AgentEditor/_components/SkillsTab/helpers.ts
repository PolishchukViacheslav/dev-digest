/** Pure helpers for the Agent Editor's Skills tab. */
import type { AgentSkillLink, Skill } from "@devdigest/shared";

/** Linked skill ids in prompt order. */
export function orderedSkillIds(links: readonly AgentSkillLink[]): string[] {
  return [...links].sort((a, b) => a.order - b.order).map((l) => l.skill_id);
}

/** `list` with the item at `from` moved to `to` (both clamped to the list). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  if (item === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Case-insensitive filter on the skill name, sorted by name. */
export function filterByName(skills: readonly Skill[], query: string): Skill[] {
  const q = query.trim().toLowerCase();
  return skills
    .filter((s) => !q || s.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}
