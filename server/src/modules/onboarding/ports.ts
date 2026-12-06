import type { RepoIntel } from '../repo-intel/types.js';

/**
 * The slice of the repo-intel facade the facts collector reads (R8: through the module's public
 * `types.ts`, as `blast/ports.ts` does).
 */
export type OnboardingIndex = Pick<
  RepoIntel,
  'getIndexState' | 'getRankedFiles' | 'getCriticalPaths' | 'getSymbolsInFiles' | 'getRepoFileFacts'
>;

/**
 * Targeted, contained reads of the default-branch clone. Every method refuses paths that escape
 * the clone and never throws; `read` returns `null` for "missing, escaping, too big, unreadable".
 */
export interface OnboardingCloneReader {
  exists(clonePath: string): Promise<boolean>;
  read(clonePath: string, rel: string): Promise<string | null>;
  /** Presence of a regular file inside the clone. Never reads the content. */
  isFile(clonePath: string, rel: string): Promise<boolean>;
}
