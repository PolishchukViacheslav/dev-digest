/** Limit-related behaviour of the eval stores on real Postgres (Testcontainers). Skips without Docker. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { DrizzleEvalCaseStore, DrizzleEvalRunStore } from '../src/modules/eval/repository.js';
import { RUN_TIMEOUT_MS } from '../src/modules/eval/constants.js';
import type { NewEvalCase, NewEvalRun } from '../src/modules/eval/ports.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const expectation = {
  type: 'must_find' as const, file: 'src/a.ts', start_line: 1, end_line: 2,
  severity: null, category: null, title: null,
};
const input = { diff: 'diff --git a/src/a.ts b/src/a.ts\n@@ -1 +1 @@\n+x\n', files: ['src/a.ts'], pr: { title: 'T', description: 'D' } };

const newCase = (workspaceId: string, agentId: string): NewEvalCase => ({
  workspaceId, agentId, name: 'c', expectation, input, notes: null, source: null, sourceFindingId: null, now: new Date(),
});

d('eval limits on Postgres (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  let cases: DrizzleEvalCaseStore;
  let runs: DrizzleEvalRunStore;

  beforeAll(async () => {
    pg = await startPg();
    const [w] = await pg.handle.db.insert(t.workspaces).values({ name: 'limits' }).returning();
    ws = w!.id;
    cases = new DrizzleEvalCaseStore(pg.handle.db);
    runs = new DrizzleEvalRunStore(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('concurrent inserts at the limit never exceed it: exactly maxCases succeed, the rest report limitReached', async () => {
    const agent = randomUUID();
    const other = randomUUID();
    const max = 5;
    const out = await Promise.all(Array.from({ length: 20 }, () => cases.insert(newCase(ws, agent), max)));
    expect(out.filter((r) => 'id' in r)).toHaveLength(max);
    expect(out.filter((r) => 'limitReached' in r)).toHaveLength(20 - max);
    expect(await cases.countByOwner(ws, agent)).toBe(max);
    // The lock is per agent: another agent is unaffected.
    expect('id' in (await cases.insert(newCase(ws, other), max))).toBe(true);
  });

  it('finishStale finishes only overdue running runs; unfinished snapshot cases become run_timeout', async () => {
    const agent = randomUUID();
    const started = new Date(Date.now() - RUN_TIMEOUT_MS - 1_000);
    const refs = ['k1', 'k2', 'k3'].map((id) => ({ id, name: id, expectation, fingerprint: 'f' }));
    const run = await runs.insertRunning({
      workspaceId: ws, agentId: agent, agentName: 'A', startedAt: started, datasetVersion: 'a'.repeat(64),
      config: { agent_version: 1, provider: 'openrouter', model: 'm', system_prompt: 'p', strategy: 'single-pass', skills: [] },
      cases: refs,
    } satisfies NewEvalRun);
    await runs.appendResult(run!.id, {
      case_id: 'k1', case_name: 'k1', expectation, status: 'passed', error: null, findings: [], dropped: [],
      tokens_in: 1, tokens_out: 1, cost_usd: 0.01, duration_ms: 1,
    });

    // Not yet overdue relative to a cut-off before its start: untouched.
    await runs.finishStale(ws, agent, new Date(started.getTime() - 1));
    expect((await runs.get(ws, agent, run!.id))!.summary.status).toBe('running');

    await runs.finishStale(ws, agent, new Date(Date.now() - RUN_TIMEOUT_MS));
    const stored = (await runs.get(ws, agent, run!.id))!;
    expect(stored.summary.status).toBe('completed');
    expect(stored.summary.finished_at).not.toBeNull();
    expect(stored.results.filter((r) => r.error === 'run_timeout').map((r) => r.case_id).sort()).toEqual(['k2', 'k3']);
    expect(stored.summary.progress.done).toBe(3);
    expect(stored.summary.metrics?.errored).toBe(2);
    expect(await runs.hasRunning(ws, agent)).toBe(false);
  });
});
