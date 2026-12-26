import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ManifestInvalidError } from './errors.js';

/**
 * Loads the checked-in `.devdigest/skills/<slug>.md` bodies referenced by the
 * manifest's `skills` slugs, in order. These are RESOLVED skill bodies (not
 * slugs) — `reviewPullRequest` (reviewer-core) takes strings, exactly like the
 * studio resolves slugs to DB rows before calling the same engine (AC-36
 * parity: both callers hand the engine already-resolved bodies).
 *
 * Validates that the resolved path stays inside <devdigestDir>/skills (defense in depth).
 */
export function loadSkillBodies(
  devdigestDir: string,
  slugs: readonly string[],
  readFile: typeof readFileSync = readFileSync,
): string[] {
  const skillsDir = path.join(devdigestDir, 'skills');
  const skillsDirReal = path.resolve(skillsDir);

  return slugs.map((slug) => {
    const skillPath = path.join(skillsDir, `${slug}.md`);
    const skillPathReal = path.resolve(skillPath);

    // Ensure the resolved path stays inside skillsDir
    if (!skillPathReal.startsWith(skillsDirReal + path.sep) && skillPathReal !== skillsDirReal) {
      throw new ManifestInvalidError(
        `Skill path traversal blocked: '${slug}' resolves outside ${skillsDir}`,
      );
    }

    try {
      return readFile(skillPathReal, 'utf8') as unknown as string;
    } catch (err) {
      throw new ManifestInvalidError(
        `Skill file for slug '${slug}' not found at ${skillPathReal}: ${(err as Error).message}`,
      );
    }
  });
}
