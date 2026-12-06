/** PR brief over HTTP against real Postgres: stored-vs-generated, failure mapping, tenancy, rate limit. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { ExternalServiceError } from '../src/platform/errors.js';
import * as t from '../src/db/schema.js';
import { PrBriefState, type LLMProvider } from '@devdigest/shared';
import type { ContainerOverrides } from '../src/platform/container.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = (env: Record<string, string> = {}) =>
  loadConfig({ ...process.env, NODE_ENV: 'test', ...env } as NodeJS.ProcessEnv);

const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';
const FILE = { path: 'src/a.ts', additions: 1, deletions: 0, patch: PATCH };
const ANSWER = {
  summary: 'Adds a line to a.',
  risks: [{ kind: 'logic', title: 'Edge case', explanation: 'Why.', severity: 'medium', file_refs: ['src/a.ts:2'] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'New line.' }],
};
const NO_INTENT = { get: async (_w: string, prId: string) => ({ pr_id: prId, current_head_sha: 'x', stale: false, record: null }) };
const NO_DOCS = {
  resolveForRun: async () => ({ docs: [], specsRead: [], logLine: null, capLogLine: null }),
  resolveDocsForAgents: async () => [],
  readDocs: async () => [],
};

/** Mock LLM whose next completeStructured can be made to throw. */
class SwitchLLM extends MockLLMProvider {
  failWith: Error | null = null;
  override async completeStructured<T>(req: Parameters<MockLLMProvider['completeStructured']>[0]) {
    if (this.failWith) {
      this.calls.push({ method: 'completeStructured', req });
      throw this.failWith;
    }
    return super.completeStructured<T>(req as never) as never;
  }
}

d('PR brief routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let seq = 100;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'brief-it', fullName: 'acme/brief-it' })
      .returning();
    repoId = repo!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function makePr(ws = workspaceId, repo = repoId) {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo,
        number: ++seq,
        title: 'T',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'old0',
        status: 'open',
      })
      .returning();
    return pr!;
  }

  const app = (overrides: ContainerOverrides = {}, env: Record<string, string> = {}, files = [FILE]) =>
    buildApp({
      config: config(env),
      db: pg.handle.db,
      overrides: {
        github: new MockGitHubClient({ detail: { head_sha: 'sha1', files } }),
        intent: NO_INTENT,
        projectContext: NO_DOCS,
        ...overrides,
      },
    });
  const generated = (llm: LLMProvider) => ({ llm: { openai: llm, openrouter: llm } });
  const calls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured').length;

  it('GET returns the stored brief with 0 LLM calls', async () => {
    const pr = await makePr();
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm));

    const empty = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ pr_id: pr.id, stale: false, record: null });

    expect((await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` })).statusCode).toBe(200);
    expect(calls(llm)).toBe(1);

    const got = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` });
    expect(got.statusCode).toBe(200);
    expect(got.json().record.summary).toBe('Adds a line to a.');
    expect(got.json().record.head_sha).toBe('sha1');
    expect(calls(llm)).toBe(1); // GET made no model call
    await a.close();
  });

  it('a second POST replaces the record', async () => {
    const pr = await makePr();
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm));
    const first = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` })).json();
    await new Promise((r) => setTimeout(r, 5));
    const second = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` })).json();
    expect(second.record.generated_at > first.record.generated_at).toBe(true);
    const stored = (await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` })).json();
    expect(stored.record.generated_at).toBe(second.record.generated_at);
    const rows = await pg.handle.db.select().from(t.prBrief);
    expect(rows.filter((r) => r.prId === pr.id)).toHaveLength(1);
    await a.close();
  });

  it('200 bodies pass PrBriefState response validation', async () => {
    const pr = await makePr();
    const a = await app(generated(new MockLLMProvider('openai', { structured: ANSWER })));
    for (const method of ['POST', 'GET'] as const) {
      const res = await a.inject({ method, url: `/pulls/${pr.id}/brief` });
      expect(res.statusCode).toBe(200);
      expect(PrBriefState.safeParse(res.json()).success).toBe(true);
    }
    await a.close();
  });

  it('a PUT /settings risk_brief override to openrouter is used and recorded', async () => {
    const pr = await makePr();
    const or = new MockLLMProvider('openai', { structured: ANSWER });
    const oa = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app({ llm: { openai: oa, openrouter: or } });
    const put = await a.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { risk_brief: { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' } } },
    });
    expect(put.statusCode).toBe(200);
    const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
    expect(res.statusCode).toBe(200);
    expect(res.json().record).toMatchObject({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' });
    expect(calls(or)).toBe(1);
    expect(calls(oa)).toBe(0);
    await a.close();
    // restore the default so later tests resolve openai again
    const b = await app();
    await b.inject({ method: 'PUT', url: '/settings', payload: { feature_models: { risk_brief: null } } });
    await b.close();
  });

  it('no key → 500 config_error, nothing stored', async () => {
    const pr = await makePr();
    const a = await app({ secrets: new MockSecretsProvider({}) });
    const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('config_error');
    expect((await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` })).json().record).toBeNull();
    await a.close();
  });

  it('a PR of another workspace → 404 on GET and POST', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' } as never).returning();
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'zed', name: 'x', fullName: 'zed/x' })
      .returning();
    const pr = await makePr(other!.id, repo!.id);
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm));
    for (const method of ['GET', 'POST'] as const) {
      const res = await a.inject({ method, url: `/pulls/${pr.id}/brief` });
      expect(res.statusCode).toBe(404);
    }
    expect(calls(llm)).toBe(0);
    await a.close();
  });

  it('provider plain Error and ExternalServiceError → 502 with the previous record unchanged', async () => {
    const pr = await makePr();
    const llm = new SwitchLLM('openai', { structured: ANSWER });
    const a = await app(generated(llm));
    const ok = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
    expect(ok.statusCode).toBe(200);
    const before = (await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` })).json();

    for (const err of [new Error('socket hang up'), new ExternalServiceError('upstream 503')]) {
      llm.failWith = err;
      const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
      expect(res.statusCode).toBe(502);
      expect(res.json().error.code).toBe('external_service_error');
      const after = (await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` })).json();
      expect(after.record).toEqual(before.record);
    }
    await a.close();
  });

  it('zero known files → 422 with no model request', async () => {
    const pr = await makePr();
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm), {}, []);
    const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
    expect(calls(llm)).toBe(0);
    await a.close();
  });

  it('11th POST in a minute → 429 with no LLM call', async () => {
    const pr = await makePr();
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm), { NODE_ENV: 'development' });
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      codes.push((await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` })).statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    expect(calls(llm)).toBe(10);
    await a.close();
  });
});
