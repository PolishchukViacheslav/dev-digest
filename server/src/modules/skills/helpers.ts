/** Pure helpers for the skills module. No I/O. */

/** First `# heading` of a markdown document, or undefined. */
export function extractMarkdownTitle(text: string): string | undefined {
  const match = text.match(/^#\s+(.+)/m);
  return match?.[1]?.trim();
}

/** File name without directories and extension: `docs/breaking-change.md` → `breaking-change`. */
export function stemFromFilename(filename: string): string {
  const base = filename.split('/').pop() ?? filename;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * The markdown file a skill archive is about: `SKILL.md` at any depth first,
 * else the first top-level `*.md`. Undefined when the archive has none.
 */
export function pickSkillMarkdown(paths: string[]): string | undefined {
  return (
    paths.find((p) => (p.split('/').pop() ?? p).toUpperCase() === 'SKILL.MD') ??
    paths.find((p) => !p.includes('/') && p.toLowerCase().endsWith('.md'))
  );
}
