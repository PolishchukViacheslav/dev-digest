/** Onboarding tour over HTTP against real Postgres: stored-vs-generated, override, tenancy, rate limit. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { OnboardingTourState, type LLMProvider } from '@devdigest/shared';
import type { ContainerOverrides } from '../src/platform/container.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = (env: Record<string, string> = {}) =>
  loadConfig({ ...process.env, NODE_ENV: 'test', ...env } as NodeJS.ProcessEnv);

const ANSWER = {
  architecture: { body: 'A tiny service.', diagram: null },
  critical_paths: [],
  reading_path: [{ path: 'src/a.ts', why: 'Entry point.' }],
  run_locally: [],
  first_tasks: [],
};

const repoIntel = (over: { ranked?: Array<{ path: string; rank: number }>; status?: string } = {}) => {
  const ranked = over.ranked ?? [{ path: 'src/a.ts', rank: 0.9 }];
  return {
    getIndexState: async () => ({ status: over.status ?? 'full', filesIndexed: ranked.length, lastIndexedSha: 'sha1' }),
    getRankedFiles: async () => ranked,
    getCriticalPaths: async () => [],
    getSymbolsInFiles: async () => [],
    getRepoFileFacts: async () => [],
  } as never;
};

const calls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured').length;
const generated = (llm: LLMProvider) => ({ llm: { openai: llm, openrouter: llm } });

d('Onboarding tour routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let cloneDir: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    cloneDir = mkdtempSync(join(tmpdir(), 'onboarding-it-'));
    writeFileSync(join(cloneDir, 'package.json'), JSON.stringify({ scripts: { dev: 'tsx watch' } }));
    writeFileSync(join(cloneDir, 'pnpm-lock.yaml'), '');
  });
  afterAll(async () => {
    await pg?.stop();
    if (cloneDir) rmSync(cloneDir, { recursive: true, force: true });
  });

  async function makeRepo(opts: { ws?: string; clonePath?: string | null } = {}) {
    const n = ++seq;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: opts.ws ?? workspaceId,
        owner: 'acme',
        name: `tour-${n}`,
        fullName: `acme/tour-${n}`,
        clonePath: opts.clonePath === undefined ? cloneDir : opts.clonePath,
      })
      .returning();
    return repo!;
  }

  const app = (overrides: ContainerOverrides = {}, env: Record<string, string> = {}) =>
    buildApp({ config: config(env), db: pg.handle.db, overrides: { repoIntel: repoIntel(), ...overrides } });

  it('GET serves the stored tour with 0 LLM calls', async () => {
    const repo = await makeRepo();
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm));
    const url = `/repos/${repo.id}/onboarding`;

    const empty = await a.inject({ method: 'GET', url });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ repo_id: repo.id, tour: null, stale: false, current_indexed_sha: 'sha1' });

    expect((await a.inject({ method: 'POST', url })).statusCode).toBe(200);
    expect(calls(llm)).toBe(1);

    const got = await a.inject({ method: 'GET', url });
    expect(got.json().tour).toMatchObject({ mode: 'model', indexed_sha: 'sha1' });
    expect(got.json().tour.sections[0].body).toBe('A tiny service.');
    expect(calls(llm)).toBe(1);
    await a.close();
  });

  it('a PUT /settings onboarding override is used and recorded; a second POST replaces', async () => {
    const repo = await makeRepo();
    const or = new MockLLMProvider('openai', { structured: ANSWER });
    const oa = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app({ llm: { openai: oa, openrouter: or } });
    const put = await a.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { onboarding: { provider: 'openrouter', model: 'moonshotai/kimi-k2' } } },
    });
    expect(put.statusCode).toBe(200);
    const url = `/repos/${repo.id}/onboarding`;
    const first = await a.inject({ method: 'POST', url });
    expect(first.statusCode).toBe(200);
    expect(first.json().tour).toMatchObject({ provider: 'openrouter', model: 'moonshotai/kimi-k2' });
    expect(calls(or)).toBe(1);
    expect(calls(oa)).toBe(0);

    await new Promise((r) => setTimeout(r, 5));
    const second = (await a.inject({ method: 'POST', url })).json();
    expect(second.tour.generated_at > first.json().tour.generated_at).toBe(true);
    expect((await a.inject({ method: 'GET', url })).json().tour.generated_at).toBe(second.tour.generated_at);
    const rows = await pg.handle.db.select().from(t.onboarding);
    expect(rows.filter((r) => r.repoId === repo.id)).toHaveLength(1);
    await a.close();
    // restore the default so later tests resolve it again
    const b = await app();
    await b.inject({ method: 'PUT', url: '/settings', payload: { feature_models: { onboarding: null } } });
    await b.close();
  });

  it('200 bodies pass OnboardingTourState response validation', async () => {
    const repo = await makeRepo();
    const a = await app(generated(new MockLLMProvider('openai', { structured: ANSWER })));
    for (const method of ['POST', 'GET'] as const) {
      const res = await a.inject({ method, url: `/repos/${repo.id}/onboarding` });
      expect(res.statusCode).toBe(200);
      expect(OnboardingTourState.safeParse(res.json()).success).toBe(true);
    }
    await a.close();
  });

  it('no clone, `no_data` and key absent → skeleton stored', async () => {
    const repo = await makeRepo({ clonePath: null });
    const a = await app({ repoIntel: repoIntel({ ranked: [], status: 'no_data' }), secrets: new MockSecretsProvider({}) });
    const res = await a.inject({ method: 'POST', url: `/repos/${repo.id}/onboarding` });
    expect(res.statusCode).toBe(200);
    expect(res.json().tour).toMatchObject({ mode: 'skeleton', skeleton_reason: 'clone_missing', provider: null });
    expect(OnboardingTourState.safeParse(res.json()).success).toBe(true);
    const stored = (await a.inject({ method: 'GET', url: `/repos/${repo.id}/onboarding` })).json();
    expect(stored.tour.mode).toBe('skeleton');

    // clone present, key absent → model_not_configured, stored as well
    await a.close();
    const b = await app({ secrets: new MockSecretsProvider({}) });
    const withClone = await makeRepo();
    const res2 = await b.inject({ method: 'POST', url: `/repos/${withClone.id}/onboarding` });
    expect(res2.json().tour).toMatchObject({ mode: 'skeleton', skeleton_reason: 'model_not_configured' });
    await b.close();
  });

  it('a repo of another workspace → 404 on GET and POST', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' } as never).returning();
    const repo = await makeRepo({ ws: other!.id });
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm));
    for (const method of ['GET', 'POST'] as const) {
      const res = await a.inject({ method, url: `/repos/${repo.id}/onboarding` });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
    }
    expect(calls(llm)).toBe(0);
    await a.close();
  });

  it('11th POST in a minute → 429 with no LLM call', async () => {
    const repo = await makeRepo();
    const llm = new MockLLMProvider('openai', { structured: ANSWER });
    const a = await app(generated(llm), { NODE_ENV: 'development' });
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      codes.push((await a.inject({ method: 'POST', url: `/repos/${repo.id}/onboarding` })).statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    expect(calls(llm)).toBe(10);
    await a.close();
  });
});
