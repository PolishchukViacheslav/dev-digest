/** DrizzleBriefStore against real Postgres: workspace scoping, atomic refresh, upsert, newest review. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { DrizzleBriefStore } from '../src/modules/brief/repository.js';
import type { PrBriefRecord } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const record: PrBriefRecord = {
  summary: 'Adds limits.',
  intent: null,
  blast: null,
  risks: { risks: [] },
  history: { history: [] },
  review_focus: [],
  head_sha: 'old1',
  generated_at: '2026-12-06T10:00:00.000Z',
  provider: 'openrouter',
  model: 'm',
  inputs: [],
};

d('DrizzleBriefStore (Testcontainers pg)', () => {
  let pg: PgFixture;
  let store: DrizzleBriefStore;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let prId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' } as never).returning();
    otherWorkspaceId = other!.id;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'brief', fullName: 'acme/brief' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'Old title',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'old1',
        status: 'open',
      })
      .returning();
    prId = pr!.id;
    await pg.handle.db
      .insert(t.prFiles)
      .values({ prId, path: 'old.ts', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+x' });
    store = new DrizzleBriefStore(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('getBrief/getPull from another workspace return nothing', async () => {
    await store.saveBrief(prId, record);
    expect((await store.getBrief(workspaceId, prId))?.head_sha).toBe('old1');
    expect(await store.getBrief(otherWorkspaceId, prId)).toBeNull();
    expect(await store.getPull(otherWorkspaceId, prId)).toBeUndefined();
    expect((await store.getPull(workspaceId, prId))?.repo).toEqual({ owner: 'acme', name: 'brief' });
    expect(await store.getLatestReview(otherWorkspaceId, prId)).toBeNull();
  });

  it('saveBrief replaces the record and a malformed stored row reads as null', async () => {
    await store.saveBrief(prId, { ...record, summary: 'Second.' });
    expect((await store.getBrief(workspaceId, prId))?.summary).toBe('Second.');
    await pg.handle.db.update(t.prBrief).set({ json: { summary: 'old shape' } });
    expect(await store.getBrief(workspaceId, prId)).toBeNull();
  });

  it('refreshPull replaces pr_files and head_sha atomically', async () => {
    await store.refreshPull(prId, {
      title: 'New title',
      body: 'New body',
      headSha: 'new2',
      additions: 5,
      deletions: 2,
      filesCount: 2,
      files: [
        { path: 'a.ts', additions: 3, deletions: 1, patch: '@@ -1 +1 @@\n+a' },
        { path: 'b.ts', additions: 2, deletions: 1, patch: null },
      ],
    });
    const pull = await store.getPull(workspaceId, prId);
    expect(pull).toMatchObject({ title: 'New title', body: 'New body', headSha: 'new2', filesCount: 2 });
    const files = await store.getPrFiles(prId);
    expect(files.map((f) => f.path).sort()).toEqual(['a.ts', 'b.ts']);
  });

  it('getLatestReview returns the newest review row by created_at across agents', async () => {
    const mk = (verdict: string, at: string, kind: 'review' | 'summary' = 'review') => ({
      workspaceId,
      prId,
      kind,
      verdict,
      createdAt: new Date(at),
    });
    await pg.handle.db
      .insert(t.reviews)
      .values([
        mk('approve', '2026-12-01T00:00:00Z'),
        mk('request_changes', '2026-12-03T00:00:00Z'),
        mk('comment', '2026-12-05T00:00:00Z', 'summary'),
      ]);
    expect((await store.getLatestReview(workspaceId, prId))?.verdict).toBe('request_changes');
  });
});
