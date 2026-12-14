// Covers: Phase 3 over HTTP on real Postgres with a mock LLM (no real model): Run case on a finding draft stores
// nothing (EP-AC34); New eval case + a saved case run updates the row but not the history (EP-AC35, EP-AC39,
// EP-AC43); skill cases, skill suite runs with a chosen agent (EP-AC42). Skips without Docker.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';
const REVIEW = {
  verdict: 'comment', summary: 's', score: 80,
  findings: [{ id: 'f0', severity: 'WARNING', category: 'bug', title: 'finding', file: 'src/a.ts', start_line: 2, end_line: 2, rationale: 'r', confidence: 0.9 }],
};
const EXPECT = { type: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2, severity: null, category: null, title: null };
// Pasted as in the case editor: no `diff --git` line.
const INPUT = { diff: `--- a/src/a.ts\n+++ b/src/a.ts\n${PATCH}`, pr: { title: 'Add b', description: '' } };
const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured').length;

d('eval Phase 3 routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 5000;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const db = () => pg.handle.db;
  const app = (llm: MockLLMProvider) =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: { llm: { openrouter: llm, openai: llm, anthropic: llm }, secrets: new MockSecretsProvider() },
    });
  const runRows = async () => (await db().select({ n: count() }).from(t.evalRuns))[0]!.n;
  const caseRows = async () => (await db().select({ n: count() }).from(t.evalCases))[0]!.n;

  async function makeAgent(name = `agent-${++seq}`) {
    const [a] = await db()
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openrouter', model: 'm', systemPrompt: 'sys', enabled: true })
      .returning();
    return a!;
  }

  it('Run case on a "Turn into eval case" draft answers the result and stores nothing (EP-AC34)', async () => {
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const a = await app(llm);
    const agent = await makeAgent();
    const [repo] = await db().insert(t.repos).values({ workspaceId, owner: 'acme', name: `r${++seq}`, fullName: `acme/r${seq}` }).returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({ workspaceId, repoId: repo!.id, number: ++seq, title: 'PR', author: 'a', branch: 'b', base: 'main', headSha: 's', status: 'open' })
      .returning();
    await db().insert(t.prFiles).values({ prId: pr!.id, path: 'src/a.ts', additions: 1, deletions: 0, patch: PATCH });
    const [review] = await db().insert(t.reviews).values({ workspaceId, prId: pr!.id, agentId: agent.id, kind: 'review' }).returning();
    const [finding] = await db()
      .insert(t.findings)
      .values({
        reviewId: review!.id, file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'WARNING', category: 'bug',
        title: 'finding', rationale: 'r', confidence: 0.9, dismissedAt: new Date(),
      })
      .returning();
    const [runsBefore, casesBefore] = [await runRows(), await caseRows()];

    const res = await a.inject({ method: 'POST', url: `/findings/${finding!.id}/eval-case-run`, payload: { name: 'draft', expectation: EXPECT } });
    // 200 with the run result of the producing agent; a draft has no run id
    expect(res.statusCode).toBe(200);
    // the model found line 2, so the must_find draft passes with one match
    expect(res.json()).toMatchObject({ run_id: null, case_id: null, agent_id: agent.id, result: { status: 'passed' } });
    // one engine review for one case
    expect(structuredCalls(llm)).toBe(1);
    // no case and no run row was written
    expect([await runRows(), await caseRows()]).toEqual([runsBefore, casesBefore]);
    await a.close();
  });

  it('New eval case, then Run case: the row shows the result, the history stays empty (EP-AC35, EP-AC39, EP-AC43)', async () => {
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const a = await app(llm);
    const agent = await makeAgent();
    const created = await a.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: { name: 'manual', expectation: EXPECT, input: INPUT } });
    // the manual case is created with its files derived from the pasted diff
    expect(created.statusCode).toBe(201);
    // source null marks a manual case; the diff got its git header
    expect(created.json()).toMatchObject({ source: null, agent_id: agent.id, skill_id: null, input: { files: ['src/a.ts'] } });
    const caseId = created.json().id as string;

    const run = await a.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases/${caseId}/runs` });
    // the saved case's run is stored and named
    expect(run.statusCode).toBe(200);
    // it returns the stored run id and the scored result
    expect(run.json()).toMatchObject({ run_id: expect.any(String), case_id: caseId, result: { status: 'passed' } });

    const list = (await a.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json();
    // the case row's latest outcome is that run, with duration and cost fields
    expect(list[0]).toMatchObject({ last_result: { run_id: run.json().run_id, status: 'passed', matches: 1 } });
    const history = (await a.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs` })).json();
    // a single-case run never appears in the run history
    expect(history.runs).toEqual([]);
    await a.close();
  });

  it('skill cases run with the chosen agent and only that skill; the agent history stays empty (EP-AC42, EP-AC43)', async () => {
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const a = await app(llm);
    const agent = await makeAgent();
    const [skill] = await db()
      .insert(t.skills)
      .values({ workspaceId, name: `skill-${++seq}`, description: 'd', type: 'security', source: 'manual', body: 'SKILL-BODY', version: 4 })
      .returning();
    const created = await a.inject({ method: 'POST', url: `/skills/${skill!.id}/eval-cases`, payload: { name: 'sk-case', expectation: EXPECT, input: INPUT } });
    // a skill-owned case is created
    expect(created.json()).toMatchObject({ agent_id: null, skill_id: skill!.id });

    const started = await a.inject({ method: 'POST', url: `/skills/${skill!.id}/eval-runs`, payload: { agent_id: agent.id } });
    // the skill suite starts in the background with the chosen agent
    expect(started.statusCode).toBe(202);
    const runId = started.json().id as string;
    let detail = (await a.inject({ method: 'GET', url: `/skills/${skill!.id}/eval-runs/${runId}` })).json();
    for (let i = 0; i < 100 && detail.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      detail = (await a.inject({ method: 'GET', url: `/skills/${skill!.id}/eval-runs/${runId}` })).json();
    }
    // the run finished and snapshotted the agent with exactly the skill under test
    expect(detail).toMatchObject({ status: 'completed', agent_id: agent.id, config: { skills: [{ id: skill!.id, version: 4 }] } });
    // the skill body reached the model input
    expect(JSON.stringify(llm.calls.at(-1)?.req)).toContain('SKILL-BODY');
    const skillRuns = (await a.inject({ method: 'GET', url: `/skills/${skill!.id}/eval-runs` })).json();
    // the skill lists its run without a callout
    expect(skillRuns).toMatchObject({ runs: [{ id: runId }], callout: null });
    // the executing agent's history does not
    expect((await a.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs` })).json().runs).toEqual([]);
    // the run row is stored under the skill
    expect((await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, runId)))[0]).toMatchObject({ skillId: skill!.id, kind: 'suite' });
    await a.close();
  });
});
