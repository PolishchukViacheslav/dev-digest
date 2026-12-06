import { and, eq } from 'drizzle-orm';
import type { OnboardingTour } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { OnboardingRepo, OnboardingStore } from './ports.js';
import { toOnboardingRepo, toTour } from './mapper.js';

/** Drizzle implementation of the onboarding store. Returns domain/contract types only (R4). */
export class DrizzleOnboardingStore implements OnboardingStore {
  constructor(private readonly db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo | undefined> {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row && toOnboardingRepo(row);
  }

  async getTour(repoId: string): Promise<OnboardingTour | null> {
    const [row] = await this.db
      .select({ json: t.onboarding.json })
      .from(t.onboarding)
      .where(eq(t.onboarding.repoId, repoId));
    return row ? toTour(row.json) : null;
  }

  async saveTour(repoId: string, tour: OnboardingTour): Promise<void> {
    const generatedAt = new Date(tour.generated_at);
    await this.db
      .insert(t.onboarding)
      .values({ repoId, json: tour, generatedAt })
      .onConflictDoUpdate({ target: t.onboarding.repoId, set: { json: tour, generatedAt } });
  }
}
