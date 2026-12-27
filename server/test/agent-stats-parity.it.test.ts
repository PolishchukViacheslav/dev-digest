// Covers (real Postgres via Testcontainers, buildApp + fastify inject, fixed Date):
// - APD-AC18: for every agent and every window (days 1 / 7 / 30 / 90, a past custom range, a custom range ending today)
//   the /agent-performance row equals GET /agents/:id/stats field by field: runs, runs_local, runs_ci, the whole cost
//   summary (avg, total, billed / estimated, runs_without_cost, basis), average duration, accepted / dismissed / pending,
//   accept_rate, small_sample and last_run_at
// - the fixture mixes local and CI runs, billed / estimated / source-unrecorded / unknown costs, runs without a duration,
//   decided and undecided findings, an agent without runs and a deleted agent's run (it has no row on either side)
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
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

const WINDOWS: Array<{ label: string; qs: string }> = [
  { label: 'days=1', qs: '?days=1' },
  { label: 'days=7', qs: '?days=7' },
  { label: 'days=30', qs: '?days=30' },
  { label: 'days=90', qs: '?days=90' },
  { label: 'past custom range', qs: '?from=2026-12-01&to=2026-12-05' },
  { label: 'custom range ending today', qs: '?from=2026-12-10&to=2026-12-20' },
];

type RunSpec = {
  age: number;
  source: 'local' | 'ci';
  cost: number | null;
  costSource: 'provider' | 'estimate' | null;
  durationMs: number | null;
};
type ReviewSpec = { age: number; accepted: number; dismissed: number; pending: number };

d('agent stats parity: /agent-performance row vs /agents/:id/stats (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  const ids: Record<string, string> = {};

  const get = (url: string) => app.inject({ method: 'GET', url });

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [w] = await db.select().from(t.workspaces);
    const ws = w!.id;
    // the seed may add demo runs; the comparison starts from an empty run history
    await db.delete(t.findings);
    await db.delete(t.reviews);
    await db.delete(t.ciRuns);
    await db.delete(t.runTraces);
    await db.delete(t.agentRuns);

    const mkAgent = async (name: string) => {
      const [a] = await db
        .insert(t.agents)
        .values({ workspaceId: ws, name, provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
        .returning();
      return a!.id;
    };
    ids.mixed = await mkAgent('Parity Mixed');
    ids.small = await mkAgent('Parity Small');
    ids.ciOnly = await mkAgent('Parity CI only');
    ids.idle = await mkAgent('Parity Idle');

    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'acme', name: 'p', fullName: 'acme/p' }).returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({ workspaceId: ws, repoId: repo!.id, number: 1, title: 'PR 1', author: 'a', branch: 'b', base: 'main', headSha: 'x', status: 'open' })
      .returning();

    const addRuns = async (agentId: string | null, runs: RunSpec[]) => {
      for (const r of runs) {
        await db.insert(t.agentRuns).values({
          workspaceId: ws,
          agentId,
          status: 'done',
          source: r.source,
          ranAt: daysAgo(r.age),
          model: 'm-1',
          costUsd: r.cost,
          costSource: r.costSource,
          durationMs: r.durationMs,
        });
      }
    };
    const addReviews = async (agentId: string, reviews: ReviewSpec[]) => {
      for (const rv of reviews) {
        const [review] = await db
          .insert(t.reviews)
          .values({ workspaceId: ws, prId: pr!.id, agentId, kind: 'review', createdAt: daysAgo(rv.age) })
          .returning();
        const states = [
          ...Array(rv.accepted).fill('accepted'),
          ...Array(rv.dismissed).fill('dismissed'),
          ...Array(rv.pending).fill('pending'),
        ] as string[];
        for (const [i, s] of states.entries()) {
          await db.insert(t.findings).values({
            reviewId: review!.id,
            file: 'a.ts',
            startLine: i + 1,
            endLine: i + 1,
            severity: 'WARNING',
            category: 'bug',
            title: `f${i}`,
            rationale: 'r',
            confidence: 0.9,
            acceptedAt: s === 'accepted' ? daysAgo(rv.age - 0.01) : null,
            dismissedAt: s === 'dismissed' ? daysAgo(rv.age - 0.01) : null,
          });
        }
      }
    };

    // billed, estimated, source-unrecorded (cost without a source), unknown cost; with and without durations
    await addRuns(ids.mixed!, [
      { age: 0.25, source: 'local', cost: 0.4, costSource: 'provider', durationMs: 1000 },
      { age: 3, source: 'ci', cost: 0.2, costSource: 'estimate', durationMs: 3000 },
      { age: 3.5, source: 'local', cost: 0.1, costSource: null, durationMs: 2000 },
      { age: 8, source: 'local', cost: null, costSource: null, durationMs: null },
      { age: 16, source: 'local', cost: 0.5, costSource: 'provider', durationMs: 1500 },
      { age: 18.5, source: 'ci', cost: 0.2, costSource: 'provider', durationMs: 2500 },
      { age: 20, source: 'local', cost: 1.0, costSource: 'provider', durationMs: 4000 },
      { age: 60, source: 'ci', cost: null, costSource: null, durationMs: 6000 },
      { age: 85, source: 'local', cost: 0.3, costSource: 'estimate', durationMs: null },
    ]);
    await addReviews(ids.mixed!, [
      { age: 0.25, accepted: 3, dismissed: 1, pending: 0 },
      { age: 3, accepted: 2, dismissed: 0, pending: 1 },
      { age: 8, accepted: 1, dismissed: 0, pending: 0 },
      { age: 16, accepted: 0, dismissed: 1, pending: 0 },
      { age: 20, accepted: 2, dismissed: 0, pending: 0 },
      { age: 60, accepted: 0, dismissed: 5, pending: 0 },
    ]);
    await addRuns(ids.small!, [
      { age: 0.25, source: 'local', cost: 0.05, costSource: 'estimate', durationMs: 500 },
      { age: 8, source: 'local', cost: 0.1, costSource: 'provider', durationMs: null },
    ]);
    await addReviews(ids.small!, [{ age: 0.25, accepted: 1, dismissed: 1, pending: 0 }]);
    await addRuns(ids.ciOnly!, [
      { age: 3, source: 'ci', cost: 0.7, costSource: 'provider', durationMs: 4000 },
      { age: 16, source: 'ci', cost: null, costSource: null, durationMs: 1000 },
    ]);
    // a deleted agent's run (agent_id is null): counted in totals, but there is no row to compare
    await addRuns(null, [{ age: 3, source: 'local', cost: 5, costSource: 'provider', durationMs: 100 }]);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    app = await buildApp({ config, db });
  });

  afterAll(async () => {
    vi.useRealTimers();
    await app?.close();
    await pg?.stop();
  });

  it('every agent row equals that agent\'s stats in every window (APD-AC18)', async () => {
    let compared = 0;
    for (const { label, qs } of WINDOWS) {
      const perfRes = await get(`/agent-performance${qs}`);
      // both endpoints answer for this window
      expect({ label, status: perfRes.statusCode }).toEqual({ label, status: 200 });
      const perf = perfRes.json();
      const rowIds = perf.agents.map((a: { agent_id: string }) => a.agent_id);
      // the four fixture agents all have a row, the idle one included
      expect(rowIds).toEqual(expect.arrayContaining([ids.mixed, ids.small, ids.ciOnly, ids.idle]));
      // a deleted agent has no row: its run (3 days ago) is only counted in deleted_agent_runs, in the windows that reach it
      expect({ label, deleted: perf.deleted_agent_runs }).toEqual({ label, deleted: ['days=7', 'days=30', 'days=90', 'custom range ending today'].includes(label) ? 1 : 0 });

      for (const row of perf.agents as Array<Record<string, any>>) {
        const statsRes = await get(`/agents/${row.agent_id}/stats${qs}`);
        expect({ label, agent: row.name, status: statsRes.statusCode }).toEqual({ label, agent: row.name, status: 200 });
        const stats = statsRes.json();
        const at = `${label} / ${row.name}`;

        // contract: a row is the same numbers the agent's own Stats tab shows, field by field
        expect({ at, runs: row.runs }).toEqual({ at, runs: stats.runs });
        expect({ at, runs_local: row.runs_local }).toEqual({ at, runs_local: stats.runs_local });
        expect({ at, runs_ci: row.runs_ci }).toEqual({ at, runs_ci: stats.runs_ci });
        // the whole cost summary: avg, total, billed / estimated split, runs_without_cost, basis
        expect({ at, cost: row.cost }).toEqual({ at, cost: stats.cost });
        expect({ at, avg_usd: row.cost.avg_usd }).toEqual({ at, avg_usd: stats.cost.avg_usd });
        expect({ at, total_usd: row.cost.total_usd }).toEqual({ at, total_usd: stats.cost.total_usd });
        expect({ at, avg_cost_usd: row.avg_cost_usd }).toEqual({ at, avg_cost_usd: stats.avg_cost_usd });
        // average duration: the row's avg_duration_ms is the stats' avg_latency_ms
        expect({ at, duration: row.avg_duration_ms }).toEqual({ at, duration: stats.avg_latency_ms });
        expect({ at, accepted: row.accepted }).toEqual({ at, accepted: stats.accepted });
        expect({ at, dismissed: row.dismissed }).toEqual({ at, dismissed: stats.dismissed });
        expect({ at, pending: row.pending }).toEqual({ at, pending: stats.pending });
        expect({ at, accept_rate: row.accept_rate }).toEqual({ at, accept_rate: stats.accept_rate });
        expect({ at, small_sample: row.small_sample }).toEqual({ at, small_sample: stats.small_sample });
        expect({ at, last_run_at: row.last_run_at }).toEqual({ at, last_run_at: stats.last_run_at });
        compared += 1;
      }
    }
    // guard against a vacuous pass: at least the four fixture agents in each of the six windows were compared
    expect(compared).toBeGreaterThanOrEqual(4 * WINDOWS.length);
  });

  it('the fixture exercises every cost basis, a null accept rate and a small and a large sample (guards the parity test from being vacuous)', async () => {
    const bases = new Set<string>();
    const smallFlags = new Set<boolean>();
    let sawNullRate = false;
    let sawLocalAndCi = false;
    for (const { qs } of WINDOWS) {
      const perf = (await get(`/agent-performance${qs}`)).json();
      for (const row of perf.agents as Array<Record<string, any>>) {
        bases.add(row.cost.basis);
        smallFlags.add(row.small_sample);
        if (row.accept_rate === null) sawNullRate = true;
        if (row.runs_local > 0 && row.runs_ci > 0) sawLocalAndCi = true;
      }
    }
    // billed-only / estimated-only or mixed, and none (no runs or no known cost) must all appear
    expect(bases.has('none')).toBe(true);
    expect(bases.size).toBeGreaterThanOrEqual(3);
    // small_sample takes both values across the fixture
    expect([...smallFlags].sort()).toEqual([false, true]);
    // an agent without decided findings has no accept rate
    expect(sawNullRate).toBe(true);
    // at least one agent has both local and CI runs in a window
    expect(sawLocalAndCi).toBe(true);
  });
});
