/** Attachment routes against real Postgres and a real temp clone. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { DocAttachments, InheritedDoc, ProjectDocList } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('project context attachments (Testcontainers pg)', () => {
  let pg: PgFixture;
  let clone: string;
  let outside: string;
  let repoId: string;
  let foreignRepoId: string;
  let agentId: string;
  let agent2Id: string;
  let skillId: string;
  let offSkillId: string;
  let foreignAgentId: string;
  let foreignSkillId: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    const [other] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    clone = await mkdtemp(join(tmpdir(), 'pc-att-'));
    outside = await mkdtemp(join(tmpdir(), 'pc-att-out-'));
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(clone, 'docs', 'a.md'), '# a');
    await writeFile(join(clone, 'docs', 'b.md'), '# b');
    await writeFile(join(clone, 'docs', 'big.md'), 'x'.repeat(2 * 1024 * 1024 + 1));
    await writeFile(join(clone, 'docs', 'bin.md'), Buffer.from([0xff, 0xfe, 0xfd, 0x00]));
    await writeFile(join(outside, 'secret.md'), 'outside-secret');
    await symlink(join(outside, 'secret.md'), join(clone, 'docs', 'link.md'));
    const [mine] = await db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'att', fullName: 'acme/att', clonePath: clone })
      .returning();
    const [foreign] = await db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'acme', name: 'att-f', fullName: 'acme/att-f', clonePath: clone })
      .returning();
    repoId = mine!.id;
    foreignRepoId = foreign!.id;
    const base = { provider: 'openai' as const, model: 'm', systemPrompt: 'p' };
    const [a1, a2] = await db
      .insert(t.agents)
      .values([
        { ...base, workspaceId: ws!.id, name: 'att-agent' },
        { ...base, workspaceId: ws!.id, name: 'att-agent-disabled', enabled: false },
      ])
      .returning();
    const [fa] = await db.insert(t.agents).values({ ...base, workspaceId: other!.id, name: 'foreign-agent' }).returning();
    const sk = { description: 'd', type: 'custom' as const, source: 'manual' as const, body: 'b' };
    const [s1, s2] = await db
      .insert(t.skills)
      .values([
        { ...sk, workspaceId: ws!.id, name: 'on', attachedDocPaths: ['docs/b.md'] },
        { ...sk, workspaceId: ws!.id, name: 'off', enabled: false, attachedDocPaths: ['docs/a.md'] },
      ])
      .returning();
    const [fs] = await db.insert(t.skills).values({ ...sk, workspaceId: other!.id, name: 'foreign-skill' }).returning();
    agentId = a1!.id;
    agent2Id = a2!.id;
    skillId = s1!.id;
    offSkillId = s2!.id;
    foreignAgentId = fa!.id;
    foreignSkillId = fs!.id;
    await db.insert(t.agentSkills).values([
      { agentId, skillId, order: 1 },
      { agentId, skillId: offSkillId, order: 0 },
      { agentId: agent2Id, skillId, order: 0 },
    ]);
  });
  afterAll(async () => {
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
    if (outside) await rm(outside, { recursive: true, force: true });
  });

  const put = (app: Awaited<ReturnType<typeof buildApp>>, kind: 'agents' | 'skills', id: string, body: unknown) =>
    app.inject({ method: 'PUT', url: `/${kind}/${id}/context-docs`, payload: body as object });

  it('PUT stores the ordered paths only and leaves versions unchanged; GET returns the same list', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    const db = pg.handle.db;
    const [a0] = await db.select().from(t.agents).where(eq(t.agents.id, agentId));
    const [s0] = await db.select().from(t.skills).where(eq(t.skills.id, skillId));
    const versionsBefore = await db.select().from(t.agentVersions).where(eq(t.agentVersions.agentId, agentId));

    const res = await put(app, 'agents', agentId, { repo_id: repoId, paths: ['docs/b.md', 'docs/a.md'] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paths: ['docs/b.md', 'docs/a.md'] });
    const got = await app.inject({ method: 'GET', url: `/agents/${agentId}/context-docs` });
    expect(got.json() as DocAttachments).toEqual({ paths: ['docs/b.md', 'docs/a.md'] });

    const sres = await put(app, 'skills', skillId, { repo_id: repoId, paths: ['docs/b.md'] });
    expect(sres.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/skills/${skillId}/context-docs` })).json()).toEqual({
      paths: ['docs/b.md'],
    });

    const [a1] = await db.select().from(t.agents).where(eq(t.agents.id, agentId));
    const [s1] = await db.select().from(t.skills).where(eq(t.skills.id, skillId));
    expect(a1!.version).toBe(a0!.version);
    expect(s1!.version).toBe(s0!.version);
    expect(await db.select().from(t.agentVersions).where(eq(t.agentVersions.agentId, agentId))).toHaveLength(
      versionsBefore.length,
    );
    expect(await app.inject({ method: 'GET', url: `/agents/${agentId}/context-docs/inherited` }).then((r) => r.json())).toEqual(
      [],
    );
    await app.close();
  });

  it('a list that cannot be attached is rejected whole and the stored list is unchanged', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    const keep = ['docs/a.md'];
    expect((await put(app, 'agents', agentId, { repo_id: repoId, paths: keep })).statusCode).toBe(200);
    const stored = async () => (await app.inject({ method: 'GET', url: `/agents/${agentId}/context-docs` })).json();

    const bad: [string, string[]][] = [
      ['traversal', ['docs/a.md', '../etc/x.md']],
      ['absolute', ['/etc/x.md']],
      ['not markdown', ['docs/a.txt']],
      ['duplicate', ['docs/a.md', 'docs/a.md']],
      ['51 paths', Array.from({ length: 51 }, (_, i) => `docs/p${i}.md`)],
      ['symlink to outside', ['docs/b.md', 'docs/link.md']],
      ['oversize', ['docs/big.md']],
      ['non-UTF-8', ['docs/bin.md']],
      ['missing', ['docs/gone.md']],
    ];
    for (const [label, paths] of bad) {
      const res = await put(app, 'agents', agentId, { repo_id: repoId, paths });
      expect(res.statusCode, label).toBe(422);
      expect(await stored(), label).toEqual({ paths: keep });
    }
    const link = await put(app, 'agents', agentId, { repo_id: repoId, paths: ['docs/link.md'] });
    expect(link.body).toContain('docs/link.md');
    expect(link.body).not.toContain('outside-secret');
    const skill = await put(app, 'skills', skillId, { repo_id: repoId, paths: ['docs/link.md'] });
    expect(skill.statusCode).toBe(422);
    expect((await app.inject({ method: 'GET', url: `/skills/${skillId}/context-docs` })).json()).toEqual({
      paths: ['docs/b.md'],
    });
    expect((await put(app, 'agents', agentId, { paths: ['docs/a.md'] })).statusCode).toBe(422);
    await app.close();
  });

  it('agent, skill or repo of another workspace -> 404', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    for (const url of [`/agents/${foreignAgentId}/context-docs`, `/agents/${foreignAgentId}/context-docs/inherited`, `/skills/${foreignSkillId}/context-docs`]) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(404);
    }
    expect((await put(app, 'agents', foreignAgentId, { repo_id: repoId, paths: [] })).statusCode).toBe(404);
    expect((await put(app, 'skills', foreignSkillId, { repo_id: repoId, paths: [] })).statusCode).toBe(404);
    const foreignRepo = await put(app, 'agents', agentId, { repo_id: foreignRepoId, paths: ['docs/a.md'] });
    expect(foreignRepo.statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/agents/${agentId}/context-docs` })).json()).toEqual({
      paths: ['docs/a.md'],
    });
    await app.close();
  });

  it('inherited lists enabled-skill documents; list reports used_by: direct + via enabled skill, disabled agent counted, disabled skill not', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    // agent: direct a.md; enabled skill: b.md; disabled skill (linked first): a.md. agent2 (disabled): only via skill.
    expect((await put(app, 'agents', agentId, { repo_id: repoId, paths: ['docs/a.md'] })).statusCode).toBe(200);
    expect((await put(app, 'skills', skillId, { repo_id: repoId, paths: ['docs/b.md'] })).statusCode).toBe(200);
    const inh = await app.inject({ method: 'GET', url: `/agents/${agentId}/context-docs/inherited` });
    expect(inh.json() as InheritedDoc[]).toEqual([{ path: 'docs/b.md', skill_id: skillId, skill_name: 'on' }]);

    const list = (await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs` })).json() as ProjectDocList;
    const used = Object.fromEntries(list.docs.map((x) => [x.path, x.used_by]));
    expect(used['docs/a.md']).toBe(1); // agent directly; the disabled skill's a.md does not count
    expect(used['docs/b.md']).toBe(2); // agent and the disabled agent, both through the enabled skill
    await app.close();
  });
});
