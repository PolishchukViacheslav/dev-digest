/** Eval pipeline over HTTP against real Postgres. The mock LLM makes every model call; none is real. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, and } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = (env: Record<string, string> = {}) =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent', ...env } as NodeJS.ProcessEnv);

const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';
const REVIEW = {
  verdict: 'comment',
  summary: 's',
  score: 80,
  findings: [
    {
      id: 'f0',
      severity: 'WARNING',
      category: 'bug',
      title: 'finding',
      file: 'src/a.ts',
      start_line: 2,
      end_line: 2,
      rationale: 'r',
      confidence: 0.9,
    },
  ],
};

/** Mock LLM whose `failOnCall`-th structured call (1-based) throws. */
class SwitchLLM extends MockLLMProvider {
  failOnCall: number | null = null;
  override async completeStructured<T>(req: Parameters<MockLLMProvider['completeStructured']>[0]) {
    const n = this.calls.filter((c) => c.method === 'completeStructured').length + 1;
    if (this.failOnCall === n) {
      this.calls.push({ method: 'completeStructured', req });
      throw new Error('provider exploded');
    }
    return super.completeStructured<T>(req as never) as never;
  }
}
const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured').length;

d('eval routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let seq = 1000;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'eval-it', fullName: 'acme/eval-it' })
      .returning();
    repoId = repo!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const db = () => pg.handle.db;

  function makeLlm() {
    return new SwitchLLM('openai', { structured: REVIEW });
  }
  const app = (llm: MockLLMProvider = makeLlm(), env: Record<string, string> = {}) =>
    buildApp({
      config: config(env),
      db: db(),
      overrides: {
        llm: { openrouter: llm, openai: llm, anthropic: llm },
        secrets: new MockSecretsProvider(),
      },
    });

  async function makeAgent(ws = workspaceId, name = `agent-${++seq}`) {
    const [a] = await db()
      .insert(t.agents)
      .values({ workspaceId: ws, name, provider: 'openrouter', model: 'm', systemPrompt: 'sys', enabled: true })
      .returning();
    return a!;
  }

  async function makeTriagedFinding(
    decision: 'accepted' | 'dismissed' | null,
    opts: { agentId?: string | null; file?: string; patch?: string | null; ws?: string; repo?: string } = {},
  ) {
    const ws = opts.ws ?? workspaceId;
    const file = opts.file ?? 'src/a.ts';
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: opts.repo ?? repoId,
        number: ++seq,
        title: 'PR title',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'sha1',
        status: 'open',
      })
      .returning();
    const patch = opts.patch === undefined ? PATCH : opts.patch;
    if (patch !== null) await db().insert(t.prFiles).values({ prId: pr!.id, path: file, additions: 1, deletions: 0, patch });
    const agentId = opts.agentId === undefined ? (await makeAgent(ws)).id : opts.agentId;
    const [review] = await db()
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: pr!.id, agentId, kind: 'review' })
      .returning();
    const [finding] = await db()
      .insert(t.findings)
      .values({
        reviewId: review!.id,
        file,
        startLine: 2,
        endLine: 2,
        severity: 'WARNING',
        category: 'bug',
        title: 'finding',
        rationale: 'r',
        confidence: 0.9,
        acceptedAt: decision === 'accepted' ? new Date() : null,
        dismissedAt: decision === 'dismissed' ? new Date() : null,
      })
      .returning();
    return { finding: finding!, pr: pr!, review: review!, agentId };
  }

  const EXPECT = {
    type: 'must_find',
    file: 'src/a.ts',
    start_line: 2,
    end_line: 2,
    severity: null,
    category: null,
    title: null,
  };
  type App = Awaited<ReturnType<typeof app>>;

  async function saveCase(a: App, findingId: string, over: Record<string, unknown> = {}) {
    return a.inject({
      method: 'POST',
      url: `/findings/${findingId}/eval-case`,
      payload: { name: 'case', expectation: EXPECT, ...over },
    });
  }

  /** An agent with `n` saved cases. */
  async function agentWithCases(a: App, n: number) {
    const agent = await makeAgent();
    for (let i = 0; i < n; i++) {
      const { finding } = await makeTriagedFinding('accepted', { agentId: agent.id });
      const res = await saveCase(a, finding.id, { name: `case ${i}` });
      expect(res.statusCode).toBe(201);
    }
    return agent;
  }

  async function waitForRun(a: App, agentId: string, runId: string) {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const res = await a.inject({ method: 'GET', url: `/agents/${agentId}/eval-runs/${runId}` });
      const body = res.json();
      if (body.status !== 'running') return body;
      if (Date.now() > deadline) throw new Error('run did not finish within 10 s');
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  const startRun = async (a: App, agentId: string) => {
    const res = await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
    expect(res.statusCode).toBe(202);
    return res.json();
  };

  it('migrations apply and every eval GET answers 200 (EP-AC20)', async () => {
    const a = await app();
    const [security] = await db()
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, 'Security Reviewer')));
    for (const url of [`/agents/${security!.id}/eval-cases`, `/agents/${security!.id}/eval-runs`, '/eval/dashboard']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
    }
    await a.close();
  });

  it('preview writes 0 rows; save stores one case under the producing agent; the case is complete after its PR and review are deleted (EP-AC2, EP-AC3)', async () => {
    const a = await app();
    const { finding, pr, agentId } = await makeTriagedFinding('accepted');
    const before = await db().select().from(t.evalCases);

    const preview = await a.inject({ method: 'GET', url: `/findings/${finding.id}/eval-case-preview` });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().agent.id).toBe(agentId);
    expect(preview.json().draft.input.files).toEqual(['src/a.ts']);
    expect(await db().select().from(t.evalCases)).toHaveLength(before.length);

    const saved = await saveCase(a, finding.id);
    expect(saved.statusCode).toBe(201);
    expect(await db().select().from(t.evalCases)).toHaveLength(before.length + 1);

    await db().delete(t.pullRequests).where(eq(t.pullRequests.id, pr.id)); // cascades to the review and finding
    const got = await a.inject({ method: 'GET', url: `/agents/${agentId}/eval-cases/${saved.json().id}` });
    expect(got.statusCode).toBe(200);
    expect(got.json().input.diff).toContain('+b');
    expect(got.json().input.pr.title).toBe('PR title');
    await a.close();
  });

  it('must_not_flag without confirmation -> 422, nothing stored (EP-AC4)', async () => {
    const a = await app();
    const { finding } = await makeTriagedFinding('dismissed');
    const before = await db().select().from(t.evalCases);
    const res = await saveCase(a, finding.id, { expectation: { ...EXPECT, type: 'must_not_flag' } });
    expect(res.statusCode).toBe(422);
    expect(await db().select().from(t.evalCases)).toHaveLength(before.length);
    const ok = await saveCase(a, finding.id, { expectation: { ...EXPECT, type: 'must_not_flag' }, confirm_must_not_flag: true });
    expect(ok.statusCode).toBe(201);
    await a.close();
  });

  it('an expectation that touches no changed line -> 422 naming the field (EP-AC5)', async () => {
    const a = await app();
    const { finding } = await makeTriagedFinding('accepted');
    const res = await saveCase(a, finding.id, { expectation: { ...EXPECT, start_line: 50, end_line: 51 } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('invalid_expectation');
    expect(typeof res.json().error.details.field).toBe('string');
    await a.close();
  });

  it('saving the same finding twice -> 409 with details.existing_case_id (EP-AC21)', async () => {
    const a = await app();
    const { finding } = await makeTriagedFinding('accepted');
    const first = await saveCase(a, finding.id);
    expect(first.statusCode).toBe(201);
    const second = await saveCase(a, finding.id);
    expect(second.statusCode).toBe(409);
    expect(second.json().error.details.existing_case_id).toBe(first.json().id);
    await a.close();
  });

  it('preview 422 for untriaged, agentless, no-diff and > 64 KB fragments (EP-AC22)', async () => {
    const a = await app();
    const big = `@@ -1,1 +1,900 @@\n a\n${Array.from({ length: 899 }, (_, i) => `+${String(i).padStart(4, '0')}${'x'.repeat(100)}`).join('\n')}`;
    const cases = [
      await makeTriagedFinding(null),
      await makeTriagedFinding('accepted', { agentId: null }),
      await makeTriagedFinding('accepted', { patch: null }),
      await makeTriagedFinding('accepted', { patch: big }),
    ];
    for (const c of cases) {
      const res = await a.inject({ method: 'GET', url: `/findings/${c.finding.id}/eval-case-preview` });
      expect(res.statusCode, c.finding.id).toBe(422);
    }
    await a.close();
  });

  it('POST run -> 202 running; the mock LLM is called once per case; GET detail has dataset version, config snapshot, results, metrics, tokens, cost and duration (EP-AC8, EP-AC11)', async () => {
    const llm = makeLlm();
    const a = await app(llm);
    const agent = await agentWithCases(a, 2);
    const started = await startRun(a, agent.id);
    expect(started.status).toBe('running');
    const run = await waitForRun(a, agent.id, started.id);
    expect(run.status).toBe('completed');
    expect(structuredCalls(llm)).toBe(2);
    expect(run.dataset.version).toMatch(/^[0-9a-f]{64}$/);
    expect(run.config.system_prompt).toBe('sys');
    expect(run.results).toHaveLength(2);
    expect(run.metrics.scored).toBe(2);
    expect(run.tokens_in).toBeGreaterThan(0);
    expect(run.cost_usd).not.toBeNull();
    expect(run.duration_ms).not.toBeNull();
    await a.close();
  });

  it('1 of 3 cases fails -> completed with errored 1 and metrics over 2 (EP-AC23)', async () => {
    const llm = makeLlm();
    const a = await app(llm);
    const agent = await agentWithCases(a, 3);
    llm.failOnCall = 2;
    const started = await startRun(a, agent.id);
    const run = await waitForRun(a, agent.id, started.id);
    expect(run.status).toBe('completed');
    expect(run.metrics.errored).toBe(1);
    expect(run.metrics.scored).toBe(2);
    expect(run.results.filter((r: { status: string }) => r.status === 'errored')).toHaveLength(1);
    await a.close();
  });

  it('no cases -> 422, a second POST while running -> 409, no OpenRouter key -> 500 config_error, and no run row is created (EP-AC24)', async () => {
    const countRuns = async () => (await db().select().from(t.evalRuns)).length;

    const a = await app();
    const empty = await makeAgent();
    const n0 = await countRuns();
    expect((await a.inject({ method: 'POST', url: `/agents/${empty.id}/eval-runs` })).statusCode).toBe(422);
    expect(await countRuns()).toBe(n0);

    // A run already `running` for the agent -> 409 (inserted directly: deterministic, no race).
    const busy = await agentWithCases(a, 1);
    const [row] = await db()
      .insert(t.evalRuns)
      .values({
        workspaceId, agentId: busy.id, agentName: busy.name, status: 'running', progressTotal: 1, agentVersion: 1,
        provider: 'openrouter', model: 'm', datasetVersion: 'x', config: {}, cases: [],
      })
      .returning();
    const n1 = await countRuns();
    expect((await a.inject({ method: 'POST', url: `/agents/${busy.id}/eval-runs` })).statusCode).toBe(409);
    expect(await countRuns()).toBe(n1);
    await db().delete(t.evalRuns).where(eq(t.evalRuns.id, row!.id));

    // No key: no llm override and an empty secrets store.
    const keyless = await buildApp({ config: config(), db: db(), overrides: { secrets: new MockSecretsProvider() } });
    const withCases = await agentWithCases(a, 1);
    const n2 = await countRuns();
    const res = await keyless.inject({ method: 'POST', url: `/agents/${withCases.id}/eval-runs` });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('config_error');
    expect(await countRuns()).toBe(n2);
    await keyless.close();
    await a.close();
  });

  it('compare two finished runs -> deltas and prompt diff; the same run twice -> 422 (EP-AC17)', async () => {
    const a = await app();
    const agent = await agentWithCases(a, 1);
    const r1 = await waitForRun(a, agent.id, (await startRun(a, agent.id)).id);
    await db().update(t.agents).set({ systemPrompt: 'sys changed' }).where(eq(t.agents.id, agent.id));
    const r2 = await waitForRun(a, agent.id, (await startRun(a, agent.id)).id);

    const cmp = await a.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs/compare?base=${r1.id}&head=${r2.id}` });
    expect(cmp.statusCode).toBe(200);
    expect(cmp.json()).toHaveProperty('delta.recall');
    expect(cmp.json().same_dataset).toBe(true);
    expect(cmp.json().config_diff.system_prompt.some((l: { op: string }) => l.op !== 'equal')).toBe(true);

    const same = await a.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs/compare?base=${r1.id}&head=${r1.id}` });
    expect(same.statusCode).toBe(422);
    await a.close();
  });

  it('every eval GET makes 0 mock-LLM calls (EP-AC14)', async () => {
    const llm = makeLlm();
    const a = await app(llm);
    const agent = await agentWithCases(a, 1);
    const run = await waitForRun(a, agent.id, (await startRun(a, agent.id)).id);
    const { finding } = await makeTriagedFinding('accepted', { agentId: agent.id });
    const calls = structuredCalls(llm);
    for (const url of [
      `/findings/${finding.id}/eval-case-preview`,
      `/agents/${agent.id}/eval-cases`,
      `/agents/${agent.id}/eval-runs`,
      `/agents/${agent.id}/eval-runs/${run.id}`,
      '/eval/dashboard',
    ]) {
      expect((await a.inject({ method: 'GET', url })).statusCode, url).toBe(200);
    }
    expect(structuredCalls(llm)).toBe(calls);
    expect(llm.calls.filter((c) => c.method !== 'completeStructured')).toHaveLength(0);
    await a.close();
  });

  it("another workspace's finding, agent, case and run -> 404 (EP-AC33)", async () => {
    const a = await app();
    const [other] = await db().insert(t.workspaces).values({ name: 'other' }).returning();
    const [otherRepo] = await db()
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'o', name: 'r', fullName: 'o/r' })
      .returning();
    const foreign = await makeTriagedFinding('accepted', { ws: other!.id, repo: otherRepo!.id });
    const fAgent = foreign.agentId!;
    const [c] = await db()
      .insert(t.evalCases)
      .values({
        workspaceId: other!.id, agentId: fAgent, name: 'c', expectation: EXPECT,
        input: { diff: 'd', files: ['src/a.ts'], pr: { title: '', description: '' } },
      })
      .returning();
    const [r] = await db()
      .insert(t.evalRuns)
      .values({
        workspaceId: other!.id, agentId: fAgent, agentName: 'x', status: 'completed', progressTotal: 0, agentVersion: 1,
        provider: 'openrouter', model: 'm', datasetVersion: 'x', config: {}, cases: [],
      })
      .returning();
    const urls: [string, string][] = [
      ['GET', `/findings/${foreign.finding.id}/eval-case-preview`],
      ['GET', `/agents/${fAgent}/eval-cases`],
      ['GET', `/agents/${fAgent}/eval-cases/${c!.id}`],
      ['DELETE', `/agents/${fAgent}/eval-cases/${c!.id}`],
      ['GET', `/agents/${fAgent}/eval-runs`],
      ['GET', `/agents/${fAgent}/eval-runs/${r!.id}`],
      ['POST', `/agents/${fAgent}/eval-runs`],
    ];
    for (const [method, url] of urls) {
      const res = await a.inject({ method: method as 'GET', url });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
    expect((await a.inject({ method: 'POST', url: `/findings/${foreign.finding.id}/eval-case`, payload: { name: 'n', expectation: EXPECT } })).statusCode).toBe(404);
    await a.close();
  });

  it('the 6th POST /agents/:id/eval-runs within a minute -> 429', async () => {
    // Rate limits are off under NODE_ENV=test, so this app runs as development.
    const a = await app(makeLlm(), { NODE_ENV: 'development' });
    const url = '/agents/00000000-0000-4000-8000-000000000009/eval-runs';
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await a.inject({ method: 'POST', url })).statusCode);
    expect(codes.slice(0, 5)).not.toContain(429);
    expect(codes[5]).toBe(429);
    await a.close();
  });
});
