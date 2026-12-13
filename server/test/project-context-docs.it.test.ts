/** Project document list and preview against real Postgres and a real temp clone. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectDocContent, ProjectDocList } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('project context docs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let clone: string;
  let repoId: string;
  let foreignRepoId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    clone = await mkdtemp(join(tmpdir(), 'pc-it-'));
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(clone, 'docs', 'guide.md'), '# Guide\nSecret-of-the-clone');
    const [mine] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'ctx', fullName: 'acme/ctx', clonePath: clone })
      .returning();
    const [foreign] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'acme', name: 'foreign', fullName: 'acme/foreign', clonePath: clone })
      .returning();
    repoId = mine!.id;
    foreignRepoId = foreign!.id;
  });
  afterAll(async () => {
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  it('GET /repos/:id/context-docs returns ProjectDocList', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs` });
    expect(res.statusCode).toBe(200);
    const list = res.json() as ProjectDocList;
    expect(list).toMatchObject({ repo_id: repoId, cloned: true, total_files: 1, truncated: false });
    expect(list.docs[0]).toMatchObject({ path: 'docs/guide.md', type: 'docs', status: 'ok', used_by: 0 });

    const preview = await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs/content?path=docs/guide.md` });
    expect(preview.statusCode).toBe(200);
    expect((preview.json() as ProjectDocContent).content).toContain('Secret-of-the-clone');

    const invalid = await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs/content?path=..%2Fx.md` });
    expect(invalid.statusCode).toBe(422);
    const gone = await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs/content?path=docs/gone.md` });
    expect(gone.statusCode).toBe(404);
    await app.close();
  });

  it("list and preview of another workspace's repo -> 404 with no document data", async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    const list = await app.inject({ method: 'GET', url: `/repos/${foreignRepoId}/context-docs` });
    const preview = await app.inject({
      method: 'GET',
      url: `/repos/${foreignRepoId}/context-docs/content?path=docs/guide.md`,
    });
    for (const res of [list, preview]) {
      expect(res.statusCode).toBe(404);
      expect(res.body).not.toContain('guide.md');
      expect(res.body).not.toContain('Secret-of-the-clone');
    }
    await app.close();
  });
});
