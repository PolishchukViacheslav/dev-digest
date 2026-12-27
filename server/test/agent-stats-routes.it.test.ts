// Covers (real Postgres via Testcontainers, buildApp + fastify inject, fixed Date, every outbound double throws):
// - APD-AC5: GET /agents/:id/stats and GET /agent-performance echo the same resolved window for the same query
// - APD-AC5: 400 invalid_window (with the offending parameter) for days=14, days with from, from without to,
//   To before From, To after today and a 367-day range; a 366-day range is accepted
// - APD-AC27: both endpoints answer 200 with a contract-shaped body for days 1 / 7 / 30 / 90 and a custom range while
//   the LLM, GitHub, git, web-fetch and embedder doubles and the global fetch throw on any call, and none was called
// - security: another workspace's agent is 404 on the stats endpoint and absent from the performance endpoint
// - security: markup in an agent name or model id is returned verbatim as JSON data, never as HTML
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AgentPerformance,
  AgentStats,
  type Embedder,
  type GitClient,
  type GitHubClient,
  type LLMProvider,
  type WebFetchClient,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

// Fixed "now" (Sunday). Only Date is faked, so the pg driver's real timers keep working.
const NOW = new Date('2026-12-20T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const MARKUP_NAME = '<img src=x onerror=alert(1)> Reviewer';
const MARKUP_MODEL = '<script>alert("model")</script>';

/** A double for an outbound port: every method call is recorded and throws. `then` stays undefined so it can be returned from async code. */
function outbound<T extends object>(name: string, calls: string[], extra: Record<string, unknown> = {}): T {
  return new Proxy(extra, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      return () => {
        calls.push(`${name}.${prop}`);
        throw new Error(`unexpected outbound call: ${name}.${prop}`);
      };
    },
  }) as T;
}

d('agent stats routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let ws: string;
  let otherWs: string;
  let agentId: string;
  let markupAgentId: string;
  let otherAgentId: string;
  const outboundCalls: string[] = [];

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [w] = await db.select().from(t.workspaces);
    ws = w!.id;
    const [o] = await db.insert(t.workspaces).values({ name: 'other-routes' } as never).returning();
    otherWs = o!.id;

    const mkAgent = async (workspaceId: string, name: string) => {
      const [a] = await db
        .insert(t.agents)
        .values({ workspaceId, name, provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
        .returning();
      return a!.id;
    };
    agentId = await mkAgent(ws, 'Route Agent');
    markupAgentId = await mkAgent(ws, MARKUP_NAME);
    otherAgentId = await mkAgent(otherWs, 'Foreign Agent');

    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'acme', name: 'r', fullName: 'acme/r' }).returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({ workspaceId: ws, repoId: repo!.id, number: 1, title: 'PR 1', author: 'a', branch: 'b', base: 'main', headSha: 'x', status: 'open' })
      .returning();
    // a run with a trace (skills + memory) and a review with findings, so every query of the endpoints has rows to read
    const [run] = await db
      .insert(t.agentRuns)
      .values({ workspaceId: ws, agentId, prId: pr!.id, status: 'done', source: 'local', ranAt: daysAgo(0.5), model: 'm-1', costUsd: 0.25, costSource: 'provider', durationMs: 1500 })
      .returning();
    await db.insert(t.runTraces).values({
      runId: run!.id,
      trace: {
        prompt_assembly: { system: '', user: '', skills: '### Skill: sql (manual)\nbody' },
        memory_pulled: [{ id: 'm1', scope: 'repo', kind: 'convention', pr: null, text: 'Prefer small PRs' }],
      },
    });
    await db.insert(t.agentRuns).values({ workspaceId: ws, agentId: markupAgentId, status: 'done', source: 'local', ranAt: daysAgo(0.5), model: MARKUP_MODEL, costUsd: 0.5, costSource: 'estimate' });
    const [review] = await db.insert(t.reviews).values({ workspaceId: ws, prId: pr!.id, agentId, kind: 'review', createdAt: daysAgo(0.5) }).returning();
    await db.insert(t.findings).values({
      reviewId: review!.id,
      file: 'a.ts',
      startLine: 1,
      endLine: 1,
      severity: 'WARNING',
      category: 'bug',
      title: 't',
      rationale: 'r',
      confidence: 0.9,
      acceptedAt: daysAgo(0.4),
    });
    // another workspace's agent has a run too: it must never show up for this workspace
    await db.insert(t.agentRuns).values({ workspaceId: otherWs, agentId: otherAgentId, status: 'done', source: 'local', ranAt: daysAgo(0.5), model: 'm-x', costUsd: 9 });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubGlobal('fetch', () => {
      outboundCalls.push('fetch');
      throw new Error('unexpected outbound call: fetch');
    });
    const llm = (id: string) => outbound<LLMProvider>(`llm.${id}`, outboundCalls, { id });
    app = await buildApp({
      config,
      db,
      overrides: {
        llm: { openai: llm('openai'), anthropic: llm('anthropic'), openrouter: llm('openrouter') },
        github: outbound<GitHubClient>('github', outboundCalls),
        git: outbound<GitClient>('git', outboundCalls),
        webFetch: outbound<WebFetchClient>('webFetch', outboundCalls),
        embedder: outbound<Embedder>('embedder', outboundCalls, { dims: 1536 }),
      },
    });
  });

  afterEach(() => {
    // the doubles are only ever allowed to stay untouched
    expect(outboundCalls).toEqual([]);
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    await app?.close();
    await pg?.stop();
  });

  const get = (url: string) => app.inject({ method: 'GET', url });
  const statsUrl = (id: string, qs: string) => `/agents/${id}/stats${qs}`;
  const perfUrl = (qs: string) => `/agent-performance${qs}`;

  it('both endpoints echo the same resolved window (APD-AC5)', async () => {
    const queries: Array<{ qs: string; expected: Record<string, unknown> }> = [
      {
        // no parameter = the 30-day preset ending now
        qs: '',
        expected: { kind: 'preset', preset_days: 30, days: 30, from: '2026-11-21', to: '2026-12-20', end: NOW.toISOString(), ends_now: true, series_unit: 'day' },
      },
      { qs: '?days=1', expected: { kind: 'preset', preset_days: 1, days: 1, from: '2026-12-20', to: '2026-12-20', ends_now: true, series_unit: 'hour' } },
      { qs: '?days=7', expected: { kind: 'preset', preset_days: 7, days: 7, from: '2026-12-14', to: '2026-12-20', ends_now: true, series_unit: 'day' } },
      { qs: '?days=90', expected: { kind: 'preset', preset_days: 90, days: 90, from: '2026-09-22', to: '2026-12-20', ends_now: true, series_unit: 'day' } },
      {
        // a past custom range ends at the start of the day after To, not at now
        qs: '?from=2026-12-01&to=2026-12-05',
        expected: { kind: 'custom', preset_days: null, days: 5, from: '2026-12-01', to: '2026-12-05', start: '2026-12-01T00:00:00.000Z', end: '2026-12-06T00:00:00.000Z', ends_now: false, previous_start: '2026-11-26T00:00:00.000Z', series_unit: 'day' },
      },
      { qs: '?from=2026-12-10&to=2026-12-20', expected: { kind: 'custom', days: 11, to: '2026-12-20', end: NOW.toISOString(), ends_now: true } },
      // the longest range is 366 days; weekly buckets above 90 days
      { qs: '?from=2025-12-20&to=2026-12-20', expected: { kind: 'custom', days: 366, series_unit: 'week' } },
    ];

    for (const { qs, expected } of queries) {
      const perf = await get(perfUrl(qs));
      const stats = await get(statsUrl(agentId, qs));
      // both answer, and the echoed window is the same object for the same query
      expect({ qs, perf: perf.statusCode, stats: stats.statusCode }).toEqual({ qs, perf: 200, stats: 200 });
      const perfBody = perf.json();
      const statsBody = stats.json();
      expect(perfBody.window, qs).toEqual(statsBody.window);
      expect(perfBody.window, qs).toMatchObject(expected);
      // the flat day count equals the window's
      expect([perfBody.window_days, statsBody.window_days]).toEqual([perfBody.window.days, perfBody.window.days]);
    }
  });

  it('answers 400 invalid_window for days=14, days with from, from without to, To < From, To > today and 367 days (APD-AC5)', async () => {
    const cases: Array<{ qs: string; param: string }> = [
      { qs: '?days=14', param: 'days' },
      { qs: '?days=7&from=2026-12-01&to=2026-12-02', param: 'days' },
      { qs: '?from=2026-12-01', param: 'to' },
      { qs: '?from=2026-12-10&to=2026-12-01', param: 'from' },
      { qs: '?from=2026-12-19&to=2026-12-21', param: 'to' },
      // 2025-12-19 .. 2026-12-20 is 367 days
      { qs: '?from=2025-12-19&to=2026-12-20', param: 'from' },
    ];
    const urls = (qs: string) => [perfUrl(qs), statsUrl(agentId, qs)];
    for (const { qs, param } of cases) {
      for (const url of urls(qs)) {
        const res = await get(url);
        // contract: a bad window is a client error that names the parameter, on both endpoints
        expect({ url, status: res.statusCode, code: res.json().error?.code, param: res.json().error?.details?.param }).toEqual({
          url,
          status: 400,
          code: 'invalid_window',
          param,
        });
      }
    }
  });

  it('answers 200 for every preset and a custom range while every outbound double throws (APD-AC27)', async () => {
    const queries = ['?days=1', '?days=7', '?days=30', '?days=90', '?from=2026-12-01&to=2026-12-12'];
    for (const qs of queries) {
      const perf = await get(perfUrl(qs));
      const stats = await get(statsUrl(agentId, qs));
      expect({ qs, perf: perf.statusCode, stats: stats.statusCode }).toEqual({ qs, perf: 200, stats: 200 });
      // contract: the bodies parse with the shared schemas
      expect(AgentPerformance.safeParse(perf.json()).success, `performance ${qs}`).toBe(true);
      expect(AgentStats.safeParse(stats.json()).success, `stats ${qs}`).toBe(true);
    }
    // the run of the fixture (12 hours ago) is read from the database in the presets that reach back that far
    const week = (await get(perfUrl('?days=7'))).json();
    expect(week.runs_total).toBe(2);
    // afterEach asserts that no outbound double was called
  });

  it("another workspace's agent is 404, and its runs and name never reach this workspace's comparison (NFR Security)", async () => {
    const own = await get(statsUrl(otherAgentId, ''));
    // the agent exists, but not for this workspace: it looks absent
    expect(own.statusCode).toBe(404);
    expect(own.json().error.code).toBe('not_found');
    // a random id behaves the same
    expect((await get(statsUrl('00000000-0000-4000-8000-000000000000', ''))).statusCode).toBe(404);
    // a malformed id is refused at the edge
    expect((await get(statsUrl('not-a-uuid', ''))).statusCode).toBe(422);

    const perf = (await get(perfUrl('?days=7'))).json();
    // the other workspace's agent has no row and its $9 run is in no total
    expect(perf.agents.map((a: { agent_id: string }) => a.agent_id)).not.toContain(otherAgentId);
    expect(perf.runs_total).toBe(2);
    expect(perf.cost.total_usd).toBeCloseTo(0.75, 9);
    expect(JSON.stringify(perf)).not.toContain('Foreign Agent');
  });

  it('returns markup in an agent name or model id verbatim as JSON text, never as HTML (NFR Security)', async () => {
    const perfRes = await get(perfUrl('?days=7'));
    const statsRes = await get(statsUrl(markupAgentId, '?days=7'));

    // contract: the body is JSON, so a client that renders it as text shows the markup literally
    expect(perfRes.headers['content-type']).toMatch(/^application\/json/);
    expect(statsRes.headers['content-type']).toMatch(/^application\/json/);
    const perf = perfRes.json();
    expect(perf.agents.map((a: { name: string }) => a.name)).toContain(MARKUP_NAME);
    expect(perf.cost_by_agent.map((c: { label: string }) => c.label)).toContain(MARKUP_NAME);
    expect(perf.cost_by_model.map((c: { label: string }) => c.label)).toContain(MARKUP_MODEL);
    expect(statsRes.json().agent_name).toBe(MARKUP_NAME);
  });
});
