/** DrizzleOnboardingStore against real Postgres: tenancy, upsert, older-shape row. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { DrizzleOnboardingStore } from '../src/modules/onboarding/repository.js';
import { ONBOARDING_SECTION_TITLES, type OnboardingTour } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const kinds = ['architecture', 'critical_paths', 'run_locally', 'reading_path', 'first_tasks'] as const;
const tour = (generated_at: string): OnboardingTour => ({
  sections: kinds.map((kind) => ({ kind, title: ONBOARDING_SECTION_TITLES[kind], body: '', diagram: null, links: [], steps: [], tasks: [] })),
  indexed_sha: 'abc',
  files_indexed: 3,
  generated_at,
  mode: 'skeleton',
  skeleton_reason: 'model_failed',
  provider: null,
  model: null,
});

d('DrizzleOnboardingStore (Testcontainers pg)', () => {
  let pg: PgFixture;
  let store: DrizzleOnboardingStore;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let repoId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' } as never).returning();
    otherWorkspaceId = other!.id;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'tour', fullName: 'acme/tour', clonePath: '/tmp/x' })
      .returning();
    repoId = repo!.id;
    store = new DrizzleOnboardingStore(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('getRepo of another workspace → undefined', async () => {
    expect(await store.getRepo(otherWorkspaceId, repoId)).toBeUndefined();
    expect(await store.getRepo(workspaceId, repoId)).toEqual({
      id: repoId,
      workspaceId,
      owner: 'acme',
      name: 'tour',
      fullName: 'acme/tour',
      defaultBranch: 'main',
      clonePath: '/tmp/x',
    });
  });

  it('saveTour twice keeps one row with the new generated_at; an older-shape row reads as null', async () => {
    expect(await store.getTour(repoId)).toBeNull();
    await store.saveTour(repoId, tour('2026-12-06T10:00:00.000Z'));
    await store.saveTour(repoId, tour('2026-12-07T11:00:00.000Z'));
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.generatedAt.toISOString()).toBe('2026-12-07T11:00:00.000Z');
    expect((await store.getTour(repoId))?.generated_at).toBe('2026-12-07T11:00:00.000Z');

    await pg.handle.db.update(t.onboarding).set({ json: { sections: 'old' } });
    expect(await store.getTour(repoId)).toBeNull();
  });
});
