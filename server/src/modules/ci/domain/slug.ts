import { AGENT_SLUG_MAX } from '../constants.js';

/**
 * Kebab-case slug of a name (agent or skill): lowercase ASCII letters, digits and single dashes,
 * at most 64 chars, never starting with a dash. Falls back to 'agent' when nothing is left.
 * The result always matches the shared `CiSlug` pattern.
 */
export function agentSlug(name: string): string {
  const slug = (name ?? '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, AGENT_SLUG_MAX)
    .replace(/-+$/g, '');

  return slug || 'agent';
}

/** `base`, or `base-2`, `base-3`, … (trimmed so the result stays ≤ 64 chars) — the first one not in `used`. */
function uniqueSlug(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const head = base.slice(0, AGENT_SLUG_MAX - suffix.length).replace(/-+$/g, '');
    const candidate = `${head || 'agent'}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

/**
 * Make every slug unique while keeping the order and the first occurrence: repeats become
 * `-2`, `-3`, … Nothing is dropped, so the i-th output belongs to the i-th input.
 */
export function deduplicateSlugs(slugs: string[]): string[] {
  const used = new Set<string>();
  return slugs.map((slug) => {
    const unique = uniqueSlug(slug, used);
    used.add(unique);
    return unique;
  });
}

/** Give each linked skill a unique slug derived from its name; the manifest and the skill files share it. */
export function assignSkillSlugs<T extends { name: string }>(skills: T[]): Array<T & { slug: string }> {
  const slugs = deduplicateSlugs(skills.map((s) => agentSlug(s.name)));
  return skills.map((skill, i) => ({ ...skill, slug: slugs[i]! }));
}
