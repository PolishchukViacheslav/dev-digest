import type { SmartDiffRole } from '@devdigest/shared';
import { CLASSIFICATION_RULES, DEFAULT_ROLE } from './constants.js';

/** Pure: path → role. The first matching rule in CLASSIFICATION_RULES wins; anything else is core. */
export function classifyFile(path: string): SmartDiffRole {
  const segments = path.split('/');
  const base = segments[segments.length - 1] ?? path;
  for (const rule of CLASSIFICATION_RULES) if (rule.test(path, base, segments)) return rule.role;
  return DEFAULT_ROLE;
}
