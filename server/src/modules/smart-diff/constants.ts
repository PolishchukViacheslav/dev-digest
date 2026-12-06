import type { SmartDiffRole } from '@devdigest/shared';

/**
 * Smart Diff — role order and classification rules, in ONE place.
 *
 * Mirrors the client copy in
 * `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/constants.ts`
 * (the client classifies while this endpoint loads). Change both together; the
 * table tests on each side (`server/test/smart-diff-classify.test.ts`,
 * `DiffTab/helpers.test.ts`) use the same cases.
 */

/** Display order of the groups on the Files changed tab. */
export const SMART_DIFF_ROLE_ORDER = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
] as const satisfies readonly SmartDiffRole[];

/** A file that matches no rule is part of the change itself. */
export const DEFAULT_ROLE: SmartDiffRole = 'core';

export interface ClassificationRule {
  role: SmartDiffRole;
  /** `path` is repo-relative, `base` its last segment, `segments` the path split on `/`. */
  test: (path: string, base: string, segments: readonly string[]) => boolean;
}

const LOCK_FILES: ReadonlySet<string> = new Set(['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']);
const TEST_DIRS: ReadonlySet<string> = new Set(['test', 'tests', '__tests__']);

/**
 * Checked top to bottom; the first match wins. The order is a decision:
 *  - snapshots before tests   → `__tests__/__snapshots__/x.snap` is boilerplate
 *  - `.claude/**` before docs → agent/skill markdown is wiring (it changes agent behaviour)
 *  - tests before docs        → `e2e/README.md` is tests
 * `dist/`, `build/`, `e2e/`, `docs/`, `.github/`, `.claude/` are anchored at the repo root.
 * Matching is case-sensitive.
 */
export const CLASSIFICATION_RULES: readonly ClassificationRule[] = [
  {
    role: 'boilerplate',
    test: (_p, base, seg) =>
      base.endsWith('.lock') ||
      LOCK_FILES.has(base) ||
      seg[0] === 'dist' ||
      seg[0] === 'build' ||
      seg.includes('__snapshots__') ||
      base.endsWith('.snap') ||
      base.includes('.generated.') ||
      base.endsWith('.min.js'),
  },
  {
    role: 'tests',
    test: (p, base, seg) =>
      /\.(test|spec)\.tsx?$/.test(base) ||
      seg.slice(0, -1).some((s) => TEST_DIRS.has(s)) ||
      p.startsWith('e2e/'),
  },
  {
    role: 'wiring',
    test: (p, base) =>
      base === 'index.ts' ||
      base === 'index.js' ||
      base.includes('.config.') ||
      /^tsconfig.*\.json$/.test(base) ||
      base.startsWith('.eslintrc') ||
      base.startsWith('.env') ||
      /^docker-compose.*\.ya?ml$/.test(base) ||
      p.startsWith('.github/') ||
      p.startsWith('.claude/'),
  },
  {
    role: 'docs',
    test: (p, base) =>
      base.endsWith('.md') ||
      p.startsWith('docs/') ||
      base.startsWith('README') ||
      base.startsWith('CHANGELOG') ||
      base === 'LICENSE',
  },
];
