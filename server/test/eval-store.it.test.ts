/** Eval stores on real Postgres (Testcontainers). Skips without Docker. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import {
  DrizzleEvalCaseStore,
  DrizzleEvalFindingSource,
  DrizzleEvalRunStore,
} from '../src/modules/eval/repository.js';
import type { NewEvalCase, NewEvalRun } from '../src/modules/eval/ports.js';
import type { EvalCaseResult } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const expectation = {
  type: 'must_find' as const, file: 'src/a.ts', start_line: 1, end_line: 2,
  severity: null, category: null, title: null,
};
const input = { diff: 'diff --git a/src/a.ts b/src/a.ts\n@@ -1 +1 @@\n+x\n', files: ['src/a.ts'], pr: { title: 'T', description: 'D' } };

const newCase = (workspaceId: string, agentId: string, over: Partial<NewEvalCase> = {}): NewEvalCase => ({
  workspaceId, agentId, name: 'c', expectation, input, notes: null, source: null, sourceFindingId: null,
  now: new Date(), ...over,
});

const result = (n: number): EvalCaseResult => ({
  case_id: `c${n}`, case_name: `c${n}`, expectation, status: 'passed', error: null, findings: [], dropped: [],
  tokens_in: 1, tokens_out: 1, cost_usd: null, duration_ms: 1,
});

d('eval stores (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  let cases: DrizzleEvalCaseStore;
  let runs: DrizzleEvalRunStore;
  let findings: DrizzleEvalFindingSource;

  const newRun = (agentId: string, workspaceId = ws): NewEvalRun => ({
    workspaceId, agentId, agentName: 'Agent', startedAt: new Date(), datasetVersion: 'a'.repeat(64),
    config: { agent_version: 1, provider: 'openrouter', model: 'm', system_prompt: 'p', strategy: 'single-pass', skills: [] },
    cases: [],
  });

  beforeAll(async () => {
    pg = await startPg();
    const { db } = pg.handle;
    const [w] = await db.insert(t.workspaces).values({ name: 'w1' }).returning();
    ws = w!.id;
    cases = new DrizzleEvalCaseStore(db);
    runs = new DrizzleEvalRunStore(db);
    findings = new DrizzleEvalFindingSource(db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('three concurrent appendResult calls store three results and progress.done = 3 (EP-AC11)', async () => {
    const agent = randomUUID();
    const run = await runs.insertRunning(newRun(agent));
    expect(run).not.toBeNull();
    await Promise.all([1, 2, 3].map((n) => runs.appendResult(run!.id, result(n))));
    const stored = await runs.get(ws, agent, run!.id);
    expect(stored!.results).toHaveLength(3);
    expect(stored!.summary.progress.done).toBe(3);
    expect(stored!.results.map((r) => r.case_id).sort()).toEqual(['c1', 'c2', 'c3']);
  });

  it('a second insertRunning for the same agent returns null while the first is running', async () => {
    const agent = randomUUID();
    const first = await runs.insertRunning(newRun(agent));
    expect(first).not.toBeNull();
    expect(await runs.insertRunning(newRun(agent))).toBeNull();
    expect(await runs.hasRunning(ws, agent)).toBe(true);
    await runs.finish(first!.id, {
      status: 'completed', error: null, finishedAt: new Date(), metrics: null, costUsd: null,
      tokensIn: 0, tokensOut: 0, durationMs: 1,
    });
    expect(await runs.insertRunning(newRun(agent))).not.toBeNull();
  });

  it('the same (agent, source finding) inserted twice reports the existing case id (EP-AC21)', async () => {
    const agent = randomUUID();
    const finding = randomUUID();
    const first = await cases.insert(newCase(ws, agent, { sourceFindingId: finding }));
    expect('id' in first).toBe(true);
    const second = await cases.insert(newCase(ws, agent, { sourceFindingId: finding, name: 'again' }));
    expect(second).toEqual({ conflictCaseId: (first as { id: string }).id });
    // Curated cases (NULL source) never conflict.
    expect('id' in (await cases.insert(newCase(ws, agent)))).toBe(true);
    expect('id' in (await cases.insert(newCase(ws, agent)))).toBe(true);
  });

  it('a case keeps its frozen input after its PR and review rows are deleted (EP-AC3)', async () => {
    const { db } = pg.handle;
    const agent = randomUUID();
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'o', name: 'n', fullName: 'o/n' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({ workspaceId: ws, repoId: repo!.id, number: 1, title: 'T', author: 'a', branch: 'b', base: 'main', headSha: 'abc' })
      .returning();
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: pr!.id, agentId: agent, kind: 'review' })
      .returning();
    const [f] = await db
      .insert(t.findings)
      .values({
        reviewId: review!.id, file: 'src/a.ts', startLine: 1, endLine: 2, severity: 'warning',
        category: 'bug', title: 'x', rationale: 'r', confidence: 0.9, acceptedAt: new Date(),
      })
      .returning();

    const src = await findings.get(ws, f!.id);
    expect(src).toMatchObject({
      id: f!.id, decision: 'accepted', reviewId: review!.id, agentId: agent,
      pr: { id: pr!.id, number: 1, base: 'main', headSha: 'abc' }, repo: { owner: 'o', name: 'n' },
    });

    const created = await cases.insert(newCase(ws, agent, { sourceFindingId: f!.id }));
    const caseId = (created as { id: string }).id;
    await db.delete(t.pullRequests).where(eq(t.pullRequests.id, pr!.id));
    expect(await findings.get(ws, f!.id)).toBeNull();
    const kept = await cases.get(ws, agent, caseId);
    expect(kept?.input).toEqual(input);
  });

  it("another workspace's case and run are not found by any read or write (EP-AC33)", async () => {
    const { db } = pg.handle;
    const [other] = await db.insert(t.workspaces).values({ name: 'w2' }).returning();
    const o = other!.id;
    const agent = randomUUID();
    const created = (await cases.insert(newCase(ws, agent))) as { id: string };
    const run = (await runs.insertRunning(newRun(agent)))!;

    expect(await cases.get(o, agent, created.id)).toBeNull();
    expect(await cases.list(o, agent)).toEqual([]);
    expect(await cases.countByOwner(o, agent)).toBe(0);
    expect(await cases.snapshot(o, agent)).toEqual([]);
    expect(await cases.update(o, agent, created.id, { name: 'hacked' }, new Date())).toBeNull();
    expect(await cases.remove(o, agent, created.id)).toBe(false);
    expect((await cases.get(ws, agent, created.id))?.name).toBe('c');
    // Wrong agent in the right workspace is also a miss.
    expect(await cases.get(ws, randomUUID(), created.id)).toBeNull();

    expect(await runs.get(o, agent, run.id)).toBeNull();
    expect(await runs.list(o, agent, 10)).toEqual([]);
    expect(await runs.hasRunning(o, agent)).toBe(false);
    expect(await runs.latestFinished(o, agent)).toBeNull();
    expect((await runs.recent(o, 10))).toEqual([]);
  });
});
