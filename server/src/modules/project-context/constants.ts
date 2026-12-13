/** Project Context constants. Domain ring: no I/O, no framework imports. */

/** Default glob for project documents: specs, docs and insights folders, any depth. */
export const DEFAULT_DOC_PATTERN = '**/{specs,docs,insights}/**/*.md';

/**
 * Directories never listed. Same names as repo-intel's EXCLUDED_DIRS — copied,
 * not imported, because modules meet only at public surfaces (R8).
 */
export const EXCLUDED_DOC_DIRS = [
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  'out',
  'vendor',
  '.git',
] as const;

/** Folder names that give a document its type (deepest wins). */
export const DOC_TYPE_ROOTS = ['specs', 'docs', 'insights'] as const;

/** Appended to a document cut by the token budget. Counted inside the budget. */
export const TRUNCATION_MARKER =
  '\n\n[… document truncated by DevDigest: the project-context token budget was reached …]';

/** Most directory entries one listing walk visits; past it the walk stops and the list is truncated. */
export const MAX_WALK_ENTRIES = 20_000;
