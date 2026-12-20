import type { MemoryEntry, MemoryScope } from '@devdigest/shared';
import { AppError } from '../../../platform/errors.js';
import { STALE_DAYS } from '../constants.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** `global` and `team` apply to every repository of the workspace (DEC14). */
export const isWideScope = (scope: MemoryScope): boolean => scope !== 'repo';

/**
 * MAR-AC26: a wide scope is saved only after a separate explicit confirmation.
 * This is a domain rule, not a Zod refine, because it answers 422 `wide_scope_unconfirmed`.
 */
export function assertWideScopeConfirmed(scope: MemoryScope, confirm: boolean | undefined): void {
  if (isWideScope(scope) && confirm !== true) {
    throw new AppError(
      'wide_scope_unconfirmed',
      `Scope "${scope}" applies to every repository of the workspace; confirm it to save`,
      422,
    );
  }
}

/** DEC14: `repo` covers only its repository; `global` and `team` cover every repository. */
export function scopeCoversRepo(entry: Pick<MemoryEntry, 'scope' | 'repo_id'>, repoId: string): boolean {
  return isWideScope(entry.scope) || entry.repo_id === repoId;
}

/**
 * Whether two entries have exactly the same scope: the same `global`/`team` scope, or `repo` bound to
 * the same repository. Only such entries may be merged by the curator: merging across scopes would
 * widen an entry to every repository without the confirmation MAR-AC26 requires.
 */
export function sameScope(
  a: Pick<MemoryEntry, 'scope' | 'repo_id'>,
  b: Pick<MemoryEntry, 'scope' | 'repo_id'>,
): boolean {
  if (a.scope !== b.scope) return false;
  return isWideScope(a.scope) || a.repo_id === b.repo_id;
}

/** Whether two entries can both apply to some repository (used by the curator for conflicts). */
export function scopesOverlap(
  a: Pick<MemoryEntry, 'scope' | 'repo_id'>,
  b: Pick<MemoryEntry, 'scope' | 'repo_id'>,
): boolean {
  if (isWideScope(a.scope) || isWideScope(b.scope)) return true;
  return a.repo_id === b.repo_id;
}

/** Stale: unused for more than STALE_DAYS, or never used and created more than STALE_DAYS ago. */
export function isStale(entry: Pick<MemoryEntry, 'last_used_at' | 'created_at'>, now: Date): boolean {
  const since = Date.parse(entry.last_used_at ?? entry.created_at);
  if (Number.isNaN(since)) return false;
  return now.getTime() - since > STALE_DAYS * DAY_MS;
}
