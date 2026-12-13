/** Review runs with attached project documents, on real Postgres and a real temp clone. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Review, RunTrace } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 90, findings: [] };

d('project context in review runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let clone: string;
  let outside: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    clone = await mkdtemp(join(tmpdir(), 'pc-run-'));
    outside = await mkdtemp(join(tmpdir(), 'pc-run-out-'));
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(clone, 'docs', 'a.md'), '# Own doc\nrule: no secrets');
    await writeFile(join(clone, 'docs', 'b.md'), '# Skill doc\nfrom a skill');
    await writeFile(join(clone, 'docs', 'bin.md'), Buffer.from([0xff, 0xfe, 0xfd, 0x00]));
    await writeFile(join(outside, 'secret.md'), 'outside-secret');
    await symlink(join(outside, 'secret.md'), join(clone, 'docs', 'link.md'));
  });
  afterAll(async () => {
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
    if (outside) await rm(outside, { recursive: true, force: true });
  });

  /** One repo + PR + agent (optionally with a linked skill); returns a function that runs the review. */
  async function setup(opts: { clonePath: string | null; agentPaths: string[]; skillPaths?: string[] }) {
    const db = pg.handle.db;
    const n = seq++;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `pc-run-${n}`, fullName: `acme/pc-run-${n}`, clonePath: opts.clonePath })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 100 + n, title: 't', author: 'a', branch: 'f', base: 'main',
        headSha: `sha${n}`, additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: 'b',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
    });
    const [agent] = await db
      .insert(t.agents)
      .values({ workspaceId, name: `pc-agent-${n}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'review', attachedDocPaths: opts.agentPaths })
      .returning();
    if (opts.skillPaths) {
      const [skill] = await db
        .insert(t.skills)
        .values({ workspaceId, name: `pc-skill-${n}`, description: 'd', type: 'custom', source: 'manual', body: 'b', attachedDocPaths: opts.skillPaths })
        .returning();
      await db.insert(t.agentSkills).values({ agentId: agent!.id, skillId: skill!.id, order: 0 });
    }
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const app = await buildApp({
      config: config(),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: DIFF }), llm: { openai: llm } },
    });
    const run = async () => {
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent!.id } });
      expect(res.statusCode).toBe(200);
      const runId = res.json().runs[0].run_id as string;
      const [row] = await waitForPrRuns(db, pr!.id, { expected: 1 });
      expect(row!.status).toBe('done');
      const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json() as RunTrace;
      return { trace, llm, app };
    };
    return { run, repoId: repo!.id, agentId: agent!.id };
  }

  const contextLines = (trace: RunTrace) => trace.log.filter((l) => l.msg.startsWith('project context:'));

  it('an agent with direct + inherited paths: trace specs_read in prompt order with tokens and status, prompt_assembly.specs has one block per path labelled by path, persisted log has one `project context:` line', async () => {
    const { run } = await setup({ clonePath: clone, agentPaths: ['docs/a.md'], skillPaths: ['docs/b.md', 'docs/a.md'] });
    const { trace, app } = await run();
    expect(trace.specs_read).toEqual([
      { path: 'docs/a.md', tokens: expect.any(Number), status: 'used' },
      { path: 'docs/b.md', tokens: expect.any(Number), status: 'used' },
    ]);
    expect(trace.specs_read.every((s) => s.tokens > 0)).toBe(true);
    const specs = trace.prompt_assembly.specs as string;
    expect(specs.startsWith('## Project context\n')).toBe(true);
    expect(specs.match(/<untrusted source="/g)).toHaveLength(2);
    expect(specs.indexOf('source="docs/a.md"')).toBeLessThan(specs.indexOf('source="docs/b.md"'));
    expect(specs).toContain('rule: no secrets');
    expect(contextLines(trace)).toHaveLength(1);
    expect(contextLines(trace)[0]!.msg).toMatch(/^project context: 2 injected, ≈\d+ tokens$/);
    expect(trace.prompt_assembly.system).toContain('PROJECT CONTEXT POLICY');
    await app.close();
  });

  it('file edited after attach → the run injects the new text', async () => {
    await writeFile(join(clone, 'docs', 'edit.md'), 'version one');
    const { run } = await setup({ clonePath: clone, agentPaths: ['docs/edit.md'] });
    const first = await run();
    expect(first.trace.prompt_assembly.specs).toContain('version one');
    await first.app.close();
    await writeFile(join(clone, 'docs', 'edit.md'), 'version two');
    const { run: run2 } = await setup({ clonePath: clone, agentPaths: ['docs/edit.md'] });
    const second = await run2();
    expect(second.trace.prompt_assembly.specs).toContain('version two');
    expect(second.trace.prompt_assembly.specs).not.toContain('version one');
    await second.app.close();
  });

  it('missing, no-clone, symlink and non-UTF-8 paths are skipped and the run ends done', async () => {
    const paths = ['docs/gone.md', 'docs/link.md', 'docs/bin.md', 'docs/a.md'];
    const { run } = await setup({ clonePath: clone, agentPaths: paths });
    const { trace, app } = await run();
    expect(trace.specs_read.map((s) => [s.path, s.status])).toEqual([
      ['docs/gone.md', 'skipped_missing'],
      ['docs/link.md', 'unreadable'],
      ['docs/bin.md', 'unreadable'],
      ['docs/a.md', 'used'],
    ]);
    expect(trace.prompt_assembly.specs).not.toContain('outside-secret');
    expect(contextLines(trace)[0]!.msg).toContain('skipped: docs/gone.md (skipped_missing), docs/link.md (unreadable)');
    await app.close();

    const noClone = await setup({ clonePath: null, agentPaths: ['docs/a.md'] });
    const res = await noClone.run();
    expect(res.trace.specs_read).toEqual([{ path: 'docs/a.md', tokens: 0, status: 'skipped_missing' }]);
    expect(res.trace.prompt_assembly.specs).toBeNull();
    await res.app.close();
  });

  it('MockLLMProvider call count equals the same run without attachments', async () => {
    const withDocs = await (await setup({ clonePath: clone, agentPaths: ['docs/a.md', 'docs/b.md'] })).run();
    const without = await (await setup({ clonePath: clone, agentPaths: [] })).run();
    expect(withDocs.llm.calls.length).toBe(without.llm.calls.length);
    await withDocs.app.close();
    await without.app.close();
  });

  it('no attachments → specs null, specs_read [], system prompt has no citation policy', async () => {
    const { trace, app } = await (await setup({ clonePath: clone, agentPaths: [] })).run();
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(trace.prompt_assembly.system).not.toContain('PROJECT CONTEXT POLICY');
    expect(contextLines(trace)).toHaveLength(0);
    await app.close();
  });

  it('the facade reads resolved documents of agents workspace-scoped', async () => {
    const { agentId, repoId, run } = await setup({ clonePath: clone, agentPaths: ['docs/a.md', 'docs/link.md'], skillPaths: ['docs/b.md'] });
    const { app } = await run();
    const facade = app.container.projectContext;
    const paths = await facade.resolveDocsForAgents(workspaceId, [agentId], repoId);
    expect(paths).toEqual(['docs/a.md', 'docs/link.md', 'docs/b.md']);
    const docs = await facade.readDocs(workspaceId, repoId, paths);
    expect(docs.map((x) => [x.path, x.status, x.content === null])).toEqual([
      ['docs/a.md', 'used', false],
      ['docs/link.md', 'unreadable', true],
      ['docs/b.md', 'used', false],
    ]);
    await app.close();
  });
});
