import { OnboardingTour } from '@devdigest/shared';
import type * as t from '../../db/schema.js';
import type { OnboardingRepo } from './ports.js';

type RepoRow = typeof t.repos.$inferSelect;

export function toOnboardingRepo(row: RepoRow): OnboardingRepo {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    owner: row.owner,
    name: row.name,
    fullName: row.fullName,
    defaultBranch: row.defaultBranch,
    clonePath: row.clonePath,
  };
}

/**
 * Stored jsonb → tour. A row written in an older shape (or not an object) fails the
 * contract and maps to null, which the client shows as the empty state.
 */
export function toTour(json: unknown): OnboardingTour | null {
  const parsed = OnboardingTour.safeParse(json);
  return parsed.success ? parsed.data : null;
}
