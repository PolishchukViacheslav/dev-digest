import { AGENT_SLUG_MAX, SKILLS_DEDUP_MAX } from '../constants.js';

/**
 * Generate a kebab-case agent slug from the agent name.
 * Max 64 chars, fallback to 'agent' if empty.
 */
export function agentSlug(name: string): string {
  if (!name || name.trim().length === 0) {
    return 'agent';
  }

  const slug = name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, AGENT_SLUG_MAX);

  return slug || 'agent';
}

/**
 * Deduplicate skill slugs by appending -2, -3, etc. when duplicates are found.
 * Keeps the first occurrence and renames subsequent ones.
 */
export function deduplicateSlugs(slugs: string[]): string[] {
  const seen = new Map<string, number>();
  const result: string[] = [];

  for (const slug of slugs) {
    if (!seen.has(slug)) {
      seen.set(slug, 0);
      result.push(slug);
    } else {
      const count = (seen.get(slug) ?? 0) + 1;
      seen.set(slug, count);
      if (count <= SKILLS_DEDUP_MAX) {
        result.push(`${slug}-${count + 1}`);
      }
      // If count exceeds SKILLS_DEDUP_MAX, skip this skill (too many duplicates)
    }
  }

  return result;
}
