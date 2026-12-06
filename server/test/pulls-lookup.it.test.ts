/**
 * GET /repos/:id/pulls/:number against real Postgres: a PR missing from the DB
 * is imported from GitHub (MockGitHubClient) once, then served from the DB.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { PrMeta } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('GET /repos/:id/pulls/:number (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('imports a missing PR by number once, then reads it from the DB', async () => {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'lookup', fullName: 'acme/lookup' })
      .returning();
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github: new MockGitHubClient() } });

    const first = await app.inject({ method: 'GET', url: `/repos/${repo!.id}/pulls/3` });
    expect(first.statusCode).toBe(200);
    const pr = first.json() as PrMeta;
    expect(pr.number).toBe(3);
    expect(pr.id).toMatch(/^[0-9a-f-]{36}$/);

    const second = await app.inject({ method: 'GET', url: `/repos/${repo!.id}/pulls/3` });
    expect((second.json() as PrMeta).id).toBe(pr.id);
    await app.close();
  });

  it('answers 404 naming the repo when GitHub has no such PR', async () => {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'lookup-missing', fullName: 'acme/lookup-missing' })
      .returning();
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github: new MockGitHubClient({ missingPulls: [404] }) } });
    const res = await app.inject({ method: 'GET', url: `/repos/${repo!.id}/pulls/404` });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found', message: 'PR #404 does not exist in acme/lookup-missing' } });
    await app.close();
  });

  it('rejects a non-numeric PR number at the edge', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github: new MockGitHubClient() } });
    const res = await app.inject({ method: 'GET', url: '/repos/00000000-0000-0000-0000-000000000000/pulls/abc' });
    expect(res.statusCode).toBe(422);
    await app.close();
  });
});
