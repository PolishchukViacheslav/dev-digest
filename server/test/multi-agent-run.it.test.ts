// Covers:
// - a multi-agent run is recorded with linked agent runs and every id is returned before any agent finishes (MAR-AC1)
// - the status read reflects a running run and then a finished one, with a column per agent (MAR-AC13)
// - totals equal the stored sums; an unknown cost flags cost_complete false (MAR-AC23)
// - one agent of known cost and one of unknown cost: the total is the known sum and cost_complete is false (MAR-AC23)
// - GET /agents lists agents in creation order, not id order: the multi-agent colours follow it (MAR-AC12, DEC9)
// - legacy agentId / all forms return multi_run_id null and create no multi-agent run (MAR-AC4)
// - cancelling one of three agents leaves the others running and it stays cancelled (MAR-AC21)
// - the recent-runs list returns the multi-run with its derived status
// - an invalid agent set (more than 10, duplicates, none, unknown id, an agent of another workspace) answers 400 invalid_run_request and creates nothing (MAR-AC1)
// - the all:true form runs every enabled agent, returns multi_run_id null and creates no multi-agent run (MAR-AC4)
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { LLMProvider, StructuredRequest } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { Db } from '../src/db/client.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const ROLLBACK = 'test-rollback';

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  retries: 3,
   redisUrl: x,`;

const REVIEW = {
  verdict: 'request_changes',
  summary: 'one issue',
  score: 50,
  findings: [
    {
      id: 'f1',
      severity: 'WARNING',
      category: 'bug',
      title: 'Retry count is unbounded elsewhere',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'r',
      confidence: 0.8,
      kind: 'finding',
    },
  ],
};

/** A fixed cost for every call, or a cost per model (null = the provider reported none). */
type CostOf = number | null | ((model: string) => number | null);

/** Fake provider at the LLMProvider seam; every call waits for `open()` while the gate is closed. */
class GatedLlm implements LLMProvider {
  readonly id = 'openai' as const;
  finished = 0;
  private opened: () => void = () => undefined;
  private gate: Promise<void>;
  constructor(gated: boolean, private readonly costUsd: CostOf = 0.01) {
    this.gate = gated ? new Promise<void>((r) => (this.opened = r)) : Promise.resolve();
  }
  open() {
    this.opened();
  }
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>) {
    await this.gate;
    this.finished += 1;
    return {
      data: REVIEW as unknown as T,
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: typeof this.costUsd === 'function' ? this.costUsd(req.model) : this.costUsd,
      raw: JSON.stringify(REVIEW),
      attempts: 1,
    };
  }
}

d('multi-agent runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let tx: Db;
  let rollback: () => void;
  let txDone: Promise<void>;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  beforeEach(async () => {
    await new Promise<void>((ready) => {
      txDone = pg.handle.db
        .transaction(async (handle) => {
          tx = handle as unknown as Db;
          ready();
          await new Promise<never>((_, reject) => {
            rollback = () => reject(new Error(ROLLBACK));
          });
        })
        .catch((err: Error) => {
          if (err.message !== ROLLBACK) throw err;
        });
    });
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
    rollback();
    await txDone;
  });

  async function start(llm: GatedLlm) {
    app = await buildApp({
      config: config(),
      db: tx,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: DIFF }), llm: { openai: llm } },
    });
    return app;
  }

  /** A repo, a PR with one changed file and `agentCount` agents (model `models[i]`, default gpt-4.1). */
  async function setup(a: Awaited<ReturnType<typeof buildApp>>, agentCount: number, models: string[] = []) {
    seq += 1;
    const [repo] = await tx
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `multi-${seq}`, fullName: `acme/multi-${seq}` })
      .returning();
    const [pr] = await tx
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 100 + seq,
        title: 'Add retries',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'sha1',
        status: 'needs_review',
      })
      .returning();
    await tx.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/config.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  retries: 3,\n   redisUrl: x,',
    });
    const agentIds: string[] = [];
    for (let i = 0; i < agentCount; i += 1) {
      const res = await a.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: `Agent ${seq}-${i}`, provider: 'openai', model: models[i] ?? 'gpt-4.1', system_prompt: 'review' },
      });
      agentIds.push(res.json().id);
    }
    return { pr: pr!, agentIds };
  }

  it('records one multi-agent run with linked agent runs and returns every id before any agent finishes', async () => {
    const llm = new GatedLlm(true);
    const a = await start(llm);
    const { pr, agentIds } = await setup(a, 2);

    const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds } });
    const body = res.json();
    // contract: the response carries the multi-run id and one run id per agent while nothing has finished
    expect(res.statusCode).toBe(200);
    expect(body.multi_run_id).toEqual(expect.any(String));
    expect(body.runs).toHaveLength(2);
    expect(llm.finished).toBe(0);

    const linked = await tx.select().from(t.agentRuns).where(eq(t.agentRuns.multiRunId, body.multi_run_id));
    // contract: every agent run is linked to the multi-run and starts as running
    expect(linked.map((r) => r.id).sort()).toEqual(body.runs.map((r: { run_id: string }) => r.run_id).sort());
    expect(linked.every((r) => r.status === 'running')).toBe(true);

    // status read while running
    const running = (await a.inject({ method: 'GET', url: `/multi-agent-runs/${body.multi_run_id}` })).json();
    expect(running.status).toBe('running');
    expect(running.columns.map((c: { agent_id: string }) => c.agent_id)).toEqual(agentIds);

    llm.open();
    await waitForPrRuns(tx, pr.id, { expected: 2 });
    // contract: the status read reflects the finished agents, one column each, findings grouped
    const done = (await a.inject({ method: 'GET', url: `/multi-agent-runs/${body.multi_run_id}` })).json();
    expect(done).toMatchObject({ status: 'done', agent_count: 2, cost_complete: true });
    expect(done.columns.map((c: { status: string }) => c.status)).toEqual(['done', 'done']);
    // contract: each column has verdict, score, and findings array
    expect(done.columns[0]).toMatchObject({
      agent_id: expect.any(String),
      status: 'done',
      verdict: 'request_changes',
      score: 88,
      findings: expect.arrayContaining([
        expect.objectContaining({ title: 'Retry count is unbounded elsewhere' }),
      ]),
    });
    expect(done.columns[1]).toMatchObject({
      agent_id: expect.any(String),
      status: 'done',
      verdict: 'request_changes',
      score: 88,
      findings: expect.arrayContaining([
        expect.objectContaining({ title: 'Retry count is unbounded elsewhere' }),
      ]),
    });
    // contract: totals equal the stored sums (2 × 0.01)
    expect(done.total_cost_usd).toBeCloseTo(0.02, 10);
    // contract: both agents flagged the same spot at one severity → one unanimous group
    expect(done.conflicts).toHaveLength(1);
    expect(done.conflicts[0]).toMatchObject({ divergent: false });

    const recent = (await a.inject({ method: 'GET', url: '/multi-agent-runs' })).json();
    expect(recent[0]).toMatchObject({ id: body.multi_run_id, agent_count: 2, status: 'done' });
  });

  it('flags cost_complete false when a run cost is unknown', async () => {
    const llm = new GatedLlm(false, null);
    const a = await start(llm);
    const { pr, agentIds } = await setup(a, 2);
    const body = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds } })).json();
    await waitForPrRuns(tx, pr.id, { expected: 2 });
    const done = (await a.inject({ method: 'GET', url: `/multi-agent-runs/${body.multi_run_id}` })).json();
    // contract: unknown cost is never summed around: total stays null and the run is flagged incomplete
    expect(done.total_cost_usd).toBeNull();
    expect(done.cost_complete).toBe(false);
  });

  it('sums only the known cost when one agent cost is known and the other unknown, flagged incomplete', async () => {
    // gpt-4.1 is priced; the second agent's model gets no cost from the provider
    const llm = new GatedLlm(false, (model) => (model === 'gpt-4.1' ? 0.01 : null));
    const a = await start(llm);
    const { pr, agentIds } = await setup(a, 2, ['gpt-4.1', 'unpriced-model']);
    const body = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds } })).json();
    await waitForPrRuns(tx, pr.id, { expected: 2 });
    const done = (await a.inject({ method: 'GET', url: `/multi-agent-runs/${body.multi_run_id}` })).json();
    // contract: both agents finished; the column of the unpriced agent carries no cost, the other its recorded cost
    expect(done.columns.map((c: { status: string }) => c.status)).toEqual(['done', 'done']);
    expect(done.columns.map((c: { cost_usd: number | null }) => c.cost_usd)).toEqual([0.01, null]);
    // contract: the total is the sum of the known costs only (never counting unknown as $0 or nulling it) and is flagged incomplete
    expect(done.total_cost_usd).toBeCloseTo(0.01, 10);
    expect(done.cost_complete).toBe(false);
  });

  it('GET /agents lists agents in creation order, not id order (DEC9 colour order)', async () => {
    const a = await start(new GatedLlm(false));
    // ids sort in the opposite order of creation
    const created = [
      { id: 'ffffffff-ffff-4fff-8fff-000000000001', createdAt: new Date('2020-01-01T00:00:00.000Z') },
      { id: '88888888-8888-4888-8888-000000000002', createdAt: new Date('2020-01-02T00:00:00.000Z') },
      { id: '00000000-0000-4000-8000-000000000003', createdAt: new Date('2020-01-03T00:00:00.000Z') },
    ];
    // inserted newest first, so neither insertion (heap) order nor id order matches creation order
    for (const i of [2, 0, 1]) {
      await tx
        .insert(t.agents)
        .values({ ...created[i]!, workspaceId, name: `Ordered ${i}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'review' });
    }
    const res = await a.inject({ method: 'GET', url: '/agents' });
    const ids = (res.json() as Array<{ id: string }>).map((x) => x.id);
    // contract: the list is oldest first, so these three (created long before the seeded agents) lead it in creation order
    expect(res.statusCode).toBe(200);
    expect(ids.slice(0, 3)).toEqual(created.map((c) => c.id));
  });

  it('legacy agentId / all forms return multi_run_id null and create no multi-agent run', async () => {
    const llm = new GatedLlm(false);
    const a = await start(llm);
    const { pr, agentIds } = await setup(a, 1);
    const single = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agentIds[0] } })).json();
    await waitForPrRuns(tx, pr.id, { expected: 1 });
    // contract: single-agent form keeps the old shape
    expect(single.multi_run_id).toBeNull();
    expect(await tx.select().from(t.multiAgentRuns)).toHaveLength(0);

    const invalid = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: {} });
    // contract: an empty request is still 400 invalid_run_request
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('invalid_run_request');
  });

  it('cancelling one of three agents leaves the others running and it stays cancelled', async () => {
    const llm = new GatedLlm(true);
    const a = await start(llm);
    const { pr, agentIds } = await setup(a, 3);
    const body = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds } })).json();
    const cancelId = body.runs[1].run_id as string;

    await a.inject({ method: 'POST', url: `/runs/${cancelId}/cancel` });
    const midway = (await a.inject({ method: 'GET', url: `/multi-agent-runs/${body.multi_run_id}` })).json();
    // contract: only the cancelled column changed; the other two are still running
    expect(midway.columns.map((c: { status: string }) => c.status)).toEqual(['running', 'cancelled', 'running']);

    llm.open();
    await waitForPrRuns(tx, pr.id, { expected: 3 });
    const done = (await a.inject({ method: 'GET', url: `/multi-agent-runs/${body.multi_run_id}` })).json();
    // contract: the in-flight result of the cancelled agent does not overwrite `cancelled`
    expect(done.columns.map((c: { status: string }) => c.status)).toEqual(['done', 'cancelled', 'done']);
    expect(done.status).toBe('partial');
  });

  // MAR-AC1 edge cases: the request is rejected and nothing is created.
  it('rejects an invalid agent set with 400 invalid_run_request and creates nothing', async () => {
    const llm = new GatedLlm(false);
    const a = await start(llm);
    const { pr, agentIds } = await setup(a, 2);
    // an agent that exists, but in another workspace
    const [otherWs] = await tx.insert(t.workspaces).values({ name: 'other' }).returning();
    const [foreign] = await tx
      .insert(t.agents)
      .values({ workspaceId: otherWs!.id, name: 'Foreign', provider: 'openai', model: 'gpt-4.1', systemPrompt: 'x' })
      .returning();
    const unknown = '00000000-0000-4000-8000-000000000001';
    const eleven = Array.from({ length: 11 }, (_, i) => `00000000-0000-4000-8000-${String(i + 10).padStart(12, '0')}`);

    const cases: Array<[string, string[]]> = [
      ['more than 10 agents', eleven],
      ['duplicate ids', [agentIds[0]!, agentIds[0]!]],
      ['no ids', []],
      ['an unknown id', [agentIds[0]!, unknown]],
      ['an agent of another workspace', [agentIds[0]!, foreign!.id]],
    ];
    for (const [label, ids] of cases) {
      const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: ids } });
      // contract: each invalid agent set (cases above) is rejected as an invalid run request
      expect(res.statusCode, label).toBe(400);
      expect(res.json().error.code, label).toBe('invalid_run_request');
    }
    // contract: a rejected request creates no multi-agent run and no agent run
    expect(await tx.select().from(t.multiAgentRuns)).toHaveLength(0);
    expect(await tx.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id))).toHaveLength(0);
    expect(llm.finished).toBe(0);
  });

  it('all:true runs every enabled agent, returns multi_run_id null and creates no multi-agent run', async () => {
    const llm = new GatedLlm(false);
    const a = await start(llm);
    const { pr } = await setup(a, 1);
    const enabled = await tx.select().from(t.agents).where(eq(t.agents.enabled, true));
    const res = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } });
    const body = res.json();
    // contract: the legacy all form keeps its response fields: one run per enabled agent and no multi-run id
    expect(res.statusCode).toBe(200);
    expect(body.multi_run_id).toBeNull();
    expect(body.runs).toHaveLength(enabled.length);
    await waitForPrRuns(tx, pr.id, { expected: enabled.length });
    // contract: the legacy form never creates a multi-agent run and links no run to one
    expect(await tx.select().from(t.multiAgentRuns)).toHaveLength(0);
    const runs = await tx.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(runs.every((r) => r.multiRunId === null)).toBe(true);
  });
});
