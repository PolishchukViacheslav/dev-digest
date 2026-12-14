// Covers: skill-owned cases and runs, `case` runs and their separation from histories on real Postgres
// (EP-AC35, EP-AC39, EP-AC40, EP-AC42, EP-AC43; migration 0016). Skips without Docker.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { DrizzleEvalCaseStore, DrizzleEvalRunStore } from '../src/modules/eval/repository.js';
import type { NewEvalCase, NewEvalRun } from '../src/modules/eval/ports.js';
import type { EvalCaseResult } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const expectation = {
  type: 'must_find' as const, file: 'src/a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null,
};
const input = { diff: 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -0,0 +1 @@\n+x', files: ['src/a.ts'], pr: { title: '', description: '' } };
const T0 = new Date('2026-12-14T10:00:00Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

const result = (caseId: string): EvalCaseResult => ({
  case_id: caseId, case_name: 'c', expectation, status: 'passed', error: null,
  findings: [{ file: 'src/a.ts', start_line: 1, end_line: 1, severity: 'WARNING', category: 'bug', title: 't', matches: true }],
  dropped: [], tokens_in: 10, tokens_out: 5, cost_usd: 0.02, duration_ms: 1800,
});

d('eval owners and case runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  let cases: DrizzleEvalCaseStore;
  let runs: DrizzleEvalRunStore;

  const newCase = (over: Partial<NewEvalCase>): NewEvalCase => ({
    workspaceId: ws, agentId: null, name: 'c', expectation, input, notes: null, source: null, sourceFindingId: null,
    now: T0, ...over,
  });
  const newRun = (agentId: string, over: Partial<NewEvalRun> = {}): NewEvalRun => ({
    workspaceId: ws, agentId, agentName: 'Agent', startedAt: T0, datasetVersion: 'a'.repeat(64),
    config: { agent_version: 1, provider: 'openrouter', model: 'm', system_prompt: 'p', strategy: 'single-pass', skills: [] },
    cases: [{ id: 'c', name: 'c', expectation, fingerprint: 'f' }], ...over,
  });
  const finish = (minutes: number) => ({
    status: 'completed' as const, error: null, finishedAt: at(minutes), metrics: null, costUsd: 0.02,
    tokensIn: 10, tokensOut: 5, durationMs: 1800,
  });

  beforeAll(async () => {
    pg = await startPg();
    const { db } = pg.handle;
    const [w] = await db.insert(t.workspaces).values({ name: 'owners' }).returning();
    ws = w!.id;
    cases = new DrizzleEvalCaseStore(db);
    runs = new DrizzleEvalRunStore(db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('skill-owned and agent-owned cases are listed, counted and edited per owner', async () => {
    const agent = randomUUID();
    const skill = { kind: 'skill' as const, id: randomUUID() };
    const a = (await cases.insert(newCase({ agentId: agent, name: 'agent-case' }))) as { id: string };
    const s = (await cases.insert(newCase({ skillId: skill.id, name: 'skill-case' }))) as { id: string; skill_id: string | null };
    // a skill case is stored with skill_id and no agent
    expect(s.skill_id).toBe(skill.id);
    // each owner lists only its own case
    expect([(await cases.list(ws, agent)).map((c) => c.name), (await cases.list(ws, skill)).map((c) => c.name)]).toEqual([
      ['agent-case'],
      ['skill-case'],
    ]);
    // the agent cannot read the skill's case by id
    expect(await cases.get(ws, agent, s.id)).toBeNull();
    const edited = await cases.update(ws, skill, s.id, { input: { ...input, pr: { title: 'New', description: '' } } }, at(1));
    // a manual input edit is persisted
    expect(edited?.input.pr.title).toBe('New');
    // the snapshot of each owner holds only its case
    expect([(await cases.snapshot(ws, agent)).map((c) => c.id), (await cases.snapshot(ws, skill)).map((c) => c.id)]).toEqual([[a.id], [s.id]]);
  });

  it('the check constraint refuses a case without an owner or with two', async () => {
    const base = { workspaceId: ws, name: 'x', expectation, input };
    // neither agent nor skill
    await expect(pg.handle.db.insert(t.evalCases).values({ ...base })).rejects.toThrow();
    // both agent and skill
    await expect(pg.handle.db.insert(t.evalCases).values({ ...base, agentId: randomUUID(), skillId: randomUUID() })).rejects.toThrow();
  });

  it('a case run feeds latestCaseRuns but never list, latestFinished or recent', async () => {
    const agent = randomUUID();
    const suite = await runs.insertRunning(newRun(agent));
    await runs.finish(suite!.id, finish(1));
    const caseRun = await runs.insertCaseRun({ ...newRun(agent, { startedAt: at(2) }), result: result('c'), finish: finish(3) });
    // the case run is stored finished
    expect(caseRun).toMatchObject({ status: 'completed', progress: { done: 1, total: 1 }, cost_usd: 0.02 });
    // the agent's history lists only the suite run
    expect((await runs.list(ws, agent, 50)).map((r) => r.id)).toEqual([suite!.id]);
    // the latest finished suite run is still the suite
    expect((await runs.latestFinished(ws, agent))?.summary.id).toBe(suite!.id);
    // the workspace's recent runs never include a case run
    expect((await runs.recent(ws, 50)).map((r) => r.id)).not.toContain(caseRun.id);
    // the case run is returned with its single result and finish time
    expect(await runs.latestCaseRuns(ws, agent, 10)).toEqual([{ runId: caseRun.id, finishedAt: at(3).toISOString(), result: result('c') }]);
    // a stored case run reads back with its kind
    expect((await runs.get(ws, agent, caseRun.id))?.kind).toBe('case');
  });

  it('a skill suite run is the skill history, not the agent history, and still blocks the agent (A20)', async () => {
    const agent = randomUUID();
    const skill = { kind: 'skill' as const, id: randomUUID() };
    const run = await runs.insertRunning(newRun(agent, { skillId: skill.id }));
    // listed under the skill
    expect((await runs.list(ws, skill, 50)).map((r) => r.id)).toEqual([run!.id]);
    // not under the executing agent
    expect(await runs.list(ws, agent, 50)).toEqual([]);
    // the executing agent has a running run: a second suite on it is refused by the unique index
    expect(await runs.insertRunning(newRun(agent))).toBeNull();
    await runs.finishStale(ws, skill, at(60));
    // reconciling the skill finishes its overdue run
    expect((await runs.get(ws, skill, run!.id))?.summary.status).not.toBe('running');
  });
});
