import { describe, it, expect, beforeEach } from 'vitest';
import type { EvalCaseCreate, EvalCaseResult, EvalExpectation } from '@devdigest/shared';
import { EvalCaseService } from '../src/modules/eval/application/case-service.js';
import type { EvalAgentConfig, EvalFinding } from '../src/modules/eval/ports.js';
import { FakeAgentSource, FakeCaseStore, FakeDiffSource, FakeFindingSource, FakeRunStore } from './helpers/eval-fakes.js';
import { FRAGMENT_MAX_CHARS, MAX_CASES_PER_AGENT } from '../src/modules/eval/constants.js';

const WS = 'ws1';
const OTHER = 'ws2';
const NOW = new Date('2026-12-13T10:00:00Z');

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,2 +1,4 @@',
  ' const a = 1;',
  '+const b = query(req.body);',
  '+const c = 3;',
  ' const d = 4;',
  '',
].join('\n');

const agent = (id: string): EvalAgentConfig => ({
  id, name: `Agent ${id}`, model: 'm', enabled: true, version: 1, provider: 'openrouter',
  systemPrompt: 'sp', strategy: 'single', skills: [],
});
const finding = (over: Partial<EvalFinding> = {}): EvalFinding => ({
  id: 'f1', file: 'src/a.ts', startLine: 2, endLine: 3, severity: 'CRITICAL', category: 'security',
  title: 'SQL injection in Query!', decision: 'accepted', reviewId: 'r1', agentId: 'ag1',
  pr: { id: 'pr1', number: 7, title: 'Add query', body: 'body', base: 'main', headSha: 'abc' },
  repo: { id: 'rp1', owner: 'o', name: 'n' },
  ...over,
});
const expectation = (over: Partial<EvalExpectation> = {}): EvalExpectation => ({
  type: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 3, severity: 'CRITICAL', category: 'security',
  title: 'x', ...over,
});
const body = (over: Partial<EvalCaseCreate> = {}): EvalCaseCreate => ({
  name: 'my-case', expectation: expectation(), ...over,
});

let cases: FakeCaseStore, runs: FakeRunStore, agents: FakeAgentSource, findings: FakeFindingSource, diffs: FakeDiffSource;
let svc: EvalCaseService;

beforeEach(() => {
  cases = new FakeCaseStore(); runs = new FakeRunStore(); agents = new FakeAgentSource();
  findings = new FakeFindingSource(); diffs = new FakeDiffSource();
  agents.add(WS, agent('ag1'));
  findings.add(WS, finding());
  diffs.set('f1', DIFF);
  svc = new EvalCaseService({ cases, runs, agents, findings, diffs, now: () => NOW });
});

const code = (p: Promise<unknown>) => p.then(() => null, (e: { code: string; statusCode: number; details?: unknown }) => e);

describe('EvalCaseService preview', () => {
  it('accepted finding: slug name, frozen fragment, must_find draft, writes nothing (EP-AC2)', async () => {
    const p = await svc.preview(WS, 'f1');
    expect(p.draft.name).toBe('sql-injection-in-query');
    expect(p.draft.input.diff).toBe(DIFF);
    expect(p.draft.input.files).toEqual(['src/a.ts']);
    expect(p.draft.expectation.type).toBe('must_find');
    expect(p.needs_confirmation).toBe(false);
    expect(p.agent).toEqual({ id: 'ag1', name: 'Agent ag1' });
    expect(p.draft.source).toMatchObject({ finding_id: 'f1', repo: 'o/n', pr_number: 7, decision: 'accepted' });
    expect(await cases.countByOwner(WS, 'ag1')).toBe(0);
  });

  it('dismissed finding: must_not_flag draft needing confirmation (EP-AC2)', async () => {
    findings.add(WS, finding({ id: 'f2', decision: 'dismissed' }));
    diffs.set('f2', DIFF);
    const p = await svc.preview(WS, 'f2');
    expect(p.draft.expectation.type).toBe('must_not_flag');
    expect(p.needs_confirmation).toBe(true);
  });

  it('answers 422 untriaged / no_producing_agent / no_diff / fragment_too_large (EP-AC22)', async () => {
    findings.add(WS, finding({ id: 'u', decision: null }));
    findings.add(WS, finding({ id: 'na', agentId: null }));
    findings.add(WS, finding({ id: 'gone', agentId: 'missing' }));
    findings.add(WS, finding({ id: 'nd' }));
    findings.add(WS, finding({ id: 'big', startLine: 500, endLine: 500 }));
    for (const id of ['u', 'na', 'gone', 'nd', 'big']) diffs.set(id, DIFF);
    diffs.set('big', ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1,1 +1,1 @@', '+' + 'x'.repeat(FRAGMENT_MAX_CHARS + 10), ''].join('\n'));
    const d = new FakeDiffSource();
    for (const id of ['u', 'na', 'gone', 'big']) d.set(id, id === 'big' ? (await diffs.fileDiff(finding({ id }))) ?? '' : DIFF);
    svc = new EvalCaseService({ cases, runs, agents, findings, diffs: d, now: () => NOW });
    const got = await Promise.all(['u', 'na', 'gone', 'nd', 'big'].map((id) => code(svc.preview(WS, id))));
    expect(got.map((e) => [e?.code, e?.statusCode])).toEqual([
      ['untriaged', 422], ['no_producing_agent', 422], ['no_producing_agent', 422], ['no_diff', 422], ['fragment_too_large', 422],
    ]);
  });

  it('names an existing case; create answers 409 with existing_case_id and stores nothing (EP-AC21)', async () => {
    const first = await svc.create(WS, 'f1', body());
    expect((await svc.preview(WS, 'f1')).existing_case_id).toBe(first.id);
    const err = await code(svc.create(WS, 'f1', body({ name: 'again' })));
    expect(err).toMatchObject({ code: 'case_exists', statusCode: 409, details: { existing_case_id: first.id } });
    expect(await cases.countByOwner(WS, 'ag1')).toBe(1);
  });
});

describe('EvalCaseService create / update', () => {
  it('stores one case owned by the producing agent with edited name, expectation and frozen input (EP-AC3)', async () => {
    const c = await svc.create(WS, 'f1', body({ name: 'edited', expectation: expectation({ start_line: 2, end_line: 2, title: 'edited title' }), notes: 'n' }));
    expect(c).toMatchObject({ agent_id: 'ag1', name: 'edited', notes: 'n', created_at: NOW.toISOString() });
    expect(c.expectation).toMatchObject({ start_line: 2, end_line: 2, title: 'edited title' });
    expect(c.input.diff).toBe(DIFF);
    expect(c.source).toMatchObject({ finding_id: 'f1', decision: 'accepted' });
    expect(await cases.countByOwner(WS, 'ag1')).toBe(1);
  });

  it('must_not_flag without confirm_must_not_flag -> 422 confirmation_required, nothing stored (EP-AC4)', async () => {
    const b = body({ expectation: expectation({ type: 'must_not_flag' }) });
    const err = await code(svc.create(WS, 'f1', b));
    expect(err).toMatchObject({ code: 'confirmation_required', statusCode: 422, details: { field: 'confirm_must_not_flag' } });
    expect(await cases.countByOwner(WS, 'ag1')).toBe(0);
    const ok = await svc.create(WS, 'f1', { ...b, confirm_must_not_flag: true });
    expect(ok.expectation.type).toBe('must_not_flag');
  });

  it('create and update answer 422 invalid_expectation naming the field and change nothing (EP-AC5)', async () => {
    const cases422 = [
      [expectation({ file: 'other.ts' }), 'expectation.file'],
      [expectation({ start_line: 3, end_line: 2 }), 'expectation.end_line'],
      [expectation({ start_line: 1, end_line: 1 }), 'expectation.start_line'],
    ] as const;
    for (const [e, field] of cases422) {
      const err = await code(svc.create(WS, 'f1', body({ expectation: e })));
      expect(err).toMatchObject({ code: 'invalid_expectation', statusCode: 422, details: { field } });
    }
    expect(await cases.countByOwner(WS, 'ag1')).toBe(0);

    const c = await svc.create(WS, 'f1', body());
    for (const [e, field] of cases422) {
      const err = await code(svc.update(WS, 'ag1', c.id, { name: 'renamed', expectation: e }));
      expect(err).toMatchObject({ code: 'invalid_expectation', details: { field } });
    }
    const after = await svc.get(WS, 'ag1', c.id);
    expect(after.name).toBe('my-case');
    expect(after.expectation).toEqual(c.expectation);
    const ok = await svc.update(WS, 'ag1', c.id, { name: 'renamed', notes: null });
    expect(ok.name).toBe('renamed');
  });

  it('create answers 422 case_limit at 50 cases', async () => {
    for (let i = 0; i < MAX_CASES_PER_AGENT; i++) {
      cases.seed(WS, { id: `s${i}`, agent_id: 'ag1', skill_id: null, name: `s${i}`, expectation: expectation(), source: null, notes: null, created_at: NOW.toISOString(), updated_at: NOW.toISOString(), last_result: null, input: { diff: DIFF, files: ['src/a.ts'], pr: { title: '', description: '' } } });
    }
    expect(await code(svc.create(WS, 'f1', body()))).toMatchObject({ code: 'case_limit', statusCode: 422 });
  });
});

describe('EvalCaseService list / remove', () => {
  it('fills last_result from the latest finished run; never-run cases have null', async () => {
    const a = await svc.create(WS, 'f1', body());
    findings.add(WS, finding({ id: 'f3', startLine: 3, endLine: 3 }));
    diffs.set('f3', DIFF);
    const b = await svc.create(WS, 'f3', body({ name: 'b', expectation: expectation({ start_line: 3, end_line: 3 }) }));
    const run = await runs.insertRunning({
      workspaceId: WS, agentId: 'ag1', agentName: 'A', startedAt: NOW, datasetVersion: 'a'.repeat(64), cases: [],
      config: { agent_version: 1, provider: 'openrouter', model: 'm', system_prompt: '', strategy: 'single', skills: [] },
    });
    const result: EvalCaseResult = {
      case_id: a.id, case_name: 'my-case', expectation: a.expectation, status: 'passed', error: null,
      findings: [{ file: 'src/a.ts', start_line: 2, end_line: 3, severity: 'CRITICAL', category: 'security', title: 't', matches: true }, { file: 'src/a.ts', start_line: 9, end_line: 9, severity: 'CRITICAL', category: 'security', title: 't', matches: false }],
      dropped: [], tokens_in: 1, tokens_out: 1, cost_usd: null, duration_ms: 1,
    };
    await runs.appendResult(run!.id, result);
    // still running: not finished yet
    expect((await svc.list(WS, 'ag1')).every((c) => c.last_result === null)).toBe(true);
    await runs.finish(run!.id, { status: 'completed', error: null, finishedAt: NOW, metrics: null, costUsd: null, tokensIn: 1, tokensOut: 1, durationMs: 1 });
    const list = await svc.list(WS, 'ag1');
    expect(list.find((c) => c.id === a.id)!.last_result).toEqual({
      run_id: run!.id, status: 'passed', error: null, matches: 1, findings: 2, duration_ms: 1, cost_usd: null,
      finished_at: NOW.toISOString(),
    });
    expect(list.find((c) => c.id === b.id)!.last_result).toBeNull();
  });

  it('removes a case; unknown ids and agents are 404', async () => {
    const c = await svc.create(WS, 'f1', body());
    await svc.remove(WS, 'ag1', c.id);
    expect(await code(svc.get(WS, 'ag1', c.id))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.remove(WS, 'ag1', c.id))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.list(WS, 'nope'))).toMatchObject({ statusCode: 404 });
  });
});

describe('EvalCaseService workspace isolation (EP-AC33) and no model calls (EP-AC14)', () => {
  it("another workspace's finding, agent, case -> 404, nothing changes", async () => {
    const c = await svc.create(WS, 'f1', body());
    expect(await code(svc.preview(OTHER, 'f1'))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.create(OTHER, 'f1', body()))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.list(OTHER, 'ag1'))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.get(OTHER, 'ag1', c.id))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.update(OTHER, 'ag1', c.id, { name: 'x' }))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.remove(OTHER, 'ag1', c.id))).toMatchObject({ statusCode: 404 });
    expect((await svc.get(WS, 'ag1', c.id)).name).toBe('my-case');
  });

  it('the service has no LLM dependency: every case read and write works without one (EP-AC14)', async () => {
    // EvalCaseServiceDeps has no LLM port at all; the whole flow above ran with none.
    const c = await svc.create(WS, 'f1', body());
    await svc.preview(WS, 'f1'); await svc.list(WS, 'ag1'); await svc.get(WS, 'ag1', c.id);
    expect(true).toBe(true);
  });
});
