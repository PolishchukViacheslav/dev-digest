import { parse as yamlParse } from 'yaml';
import { CiTarget } from '@devdigest/shared';

/**
 * Validate that a CI file is well-formed YAML and can be parsed as a mapping.
 * Used for GitHub Actions and CircleCI which require YAML syntax.
 * Returns { valid: true } or { valid: false, reason: string }.
 */
export function validateYamlCiFile(contents: string): { valid: true } | { valid: false; reason: string } {
  try {
    const parsed = yamlParse(contents);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, reason: 'YAML must be a mapping (object), not an array or null' };
    }
    return { valid: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { valid: false, reason: `YAML parse error: ${message}` };
  }
}

/**
 * Validate a CI file based on its target type.
 * - For 'gha' and 'circle': validates YAML syntax
 * - For 'jenkins' and 'cli': basic sanity checks only (syntax validation is deferred to execution)
 */
export function validateCiFile(
  target: CiTarget,
  contents: string,
): { valid: true } | { valid: false; reason: string } {
  if (!contents || contents.trim().length === 0) {
    return { valid: false, reason: 'CI file cannot be empty' };
  }

  if (contents.length > 65536) {
    return { valid: false, reason: 'CI file exceeds 64 KB' };
  }

  switch (target) {
    case 'gha':
    case 'circle':
      return validateYamlCiFile(contents);
    case 'jenkins':
    case 'cli':
      // Minimal validation; full syntax checks are deferred to job execution
      return { valid: true };
  }
}
