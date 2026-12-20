import { describe, it, expect, beforeEach } from 'vitest';
import type { EvalConfigSnapshot, EvalMetrics } from '@devdigest/shared';
import { computeCallout, type CalloutRunLike } from '../src/modules/eval/domain/callout.js';
import { compareRuns, type CompareRunLike } from '../src/modules/eval/domain/comparison.js';
import { EvalReportService } from '../src/modules/eval/application/report-service.js';
import type { EvalAgentConfig, RunCaseRef } from '../src/modules/eval/ports.js';
import { FakeAgentSource, FakeCaseStore, FakeRunStore } from './helpers/eval-fakes.js';

const m = (recall: number | null, precision: number | null = 1, citation: number | null = 1): EvalMetrics => ({
  recall, precision, citation_pass_rate: citation, passed: 1, scored: 1, errored: 0,
  must_find_total: 1, must_not_flag_total: 0, findings_kept: 1, invalid_citations: 0,
});
const res = (id: string, status: 'passed' | 'failed' | 'errored') => ({ case_id: id, case_name: `case ${id}`, status });
const run = (metrics: EvalMetrics | null, version: number, results: CalloutRunLike['results'] = [], status: CalloutRunLike['status'] = 'completed'): CalloutRunLike =>
  ({ status, agent_version: version, metrics, results });

describe('computeCallout (EP-AC30)', () => {
  it('picks the metric with the largest absolute delta, signed, with both versions', () => {
    const c = computeCallout([run(m(0.7, 0.9, 1), 3), run(m(0.8, 1, 1), 2)]);
    expect(c).toMatchObject({ metric: 'recall', delta_pts: -10, base_version: 2, head_version: 3 });
  });

  it('breaks ties recall, then precision, then citation', () => {
    expect(computeCallout([run(m(0.9, 0.9, 0.9), 2), run(m(1, 1, 1), 1)])?.metric).toBe('recall');
    expect(computeCallout([run(m(1, 0.9, 0.9), 2), run(m(1, 1, 1), 1)])?.metric).toBe('precision');
    expect(computeCallout([run(m(1, 1, 0.9), 2), run(m(1, 1, 1), 1)])?.metric).toBe('citation_pass_rate');
  });

  it('is null when every delta is under 1 pt, with fewer than two finished runs or with null metrics', () => {
    expect(computeCallout([run(m(0.504), 2), run(m(0.5), 1)])).toBeNull();
    expect(computeCallout([run(m(0.5), 1)])).toBeNull();
    expect(computeCallout([run(m(0.5), 2, [], 'running'), run(m(0.4), 1)])).toBeNull();
    expect(computeCallout([run(m(null, null, null), 2), run(m(0.5), 1)])).toBeNull();
  });

  it('skips a running run and compares the two latest finished ones', () => {
    const c = computeCallout([run(null, 4, [], 'running'), run(m(1), 3), run(m(0.5), 2), run(m(0), 1)]);
    expect(c).toMatchObject({ delta_pts: 50, base_version: 2, head_version: 3 });
  });

  it('names only common cases whose outcome changed, at most 5', () => {
    const ids = ['1', '2', '3', '4', '5', '6', '7'];
    const base = ids.map((i) => res(i, 'passed'));
    const head = [...ids.map((i) => res(i, 'failed')), res('new', 'failed')];
    const c = computeCallout([run(m(0.5), 2, head), run(m(1), 1, base)]);
    expect(c?.transitions).toHaveLength(5);
    expect(c?.transitions[0]).toEqual({ case_name: 'case 1', from: 'passed', to: 'failed' });
    const same = computeCallout([run(m(0.5), 2, [res('1', 'passed'), res('x', 'failed')]), run(m(1), 1, [res('1', 'passed')])]);
    expect(same?.transitions).toEqual([]);
  });
});

describe('compareRuns across datasets and configs (EP-AC27)', () => {
  const ex = { type: 'must_find' as const, file: 'a.ts', start_line: 1, end_line: 2 };
  const mk = (over: Partial<CompareRunLike> & { config?: Partial<CompareRunLike['config']> }): CompareRunLike => ({
    status: 'completed', metrics: null, cost_usd: null, duration_ms: null, dataset_version: 'v1',
    cases: [{ id: '1', name: 'one', expectation: ex, fingerprint: 'f' }],
    results: [{ case_id: '1', case_name: 'one', status: 'passed' }],
    ...over,
    config: { provider: 'openrouter', model: 'm', strategy: 'single', system_prompt: 'x', skills: [], ...over.config },
  });

  it('lists added, removed and changed cases and a provider/strategy/skill change', () => {
    const base = mk({ config: { skills: [{ id: 's1', name: 'sk1', version: 1 }] } });
    const head = mk({
      dataset_version: 'v2',
      cases: [
        { id: '1', name: 'one', expectation: ex, fingerprint: 'changed' },
        { id: '2', name: 'two', expectation: ex, fingerprint: 'f' },
      ],
      results: [{ case_id: '1', case_name: 'one', status: 'failed' }, { case_id: '2', case_name: 'two', status: 'passed' }],
      config: { provider: 'anthropic', strategy: 'multi', skills: [{ id: 's2', name: 'sk2', version: 1 }] },
    });
    const r = compareRuns(base, head);
    expect(r.same_dataset).toBe(false);
    expect(r.dataset_diff).toEqual({ added: ['two'], removed: [], changed: ['one'] });
    expect(r.transitions).toEqual([{ case_id: '1', case_name: 'one', base: 'passed', head: 'failed' }]);
    expect(r.config_diff.provider).toEqual(['openrouter', 'anthropic']);
    expect(r.config_diff.strategy).toEqual(['single', 'multi']);
    expect(r.config_diff.skills).toEqual({ added: ['sk2'], removed: ['sk1'], version_changed: [] });
    expect(compareRuns(base, base).same_dataset).toBe(true);
  });
});

describe('EvalReportService.listRuns callout (EP-AC30)', () => {
  const WS = 'ws1';
  const agent: EvalAgentConfig = {
    id: 'ag1', name: 'Agent', model: 'm', enabled: true, version: 1, provider: 'openrouter', systemPrompt: 'sp', strategy: 'single', skills: [],
  };
  const config = (v: number): EvalConfigSnapshot => ({ agent_version: v, provider: 'openrouter', model: 'm', system_prompt: 'sp', strategy: 'single', skills: [] });
  const ref: RunCaseRef = {
    id: 'c1', name: 'c1', fingerprint: 'fp',
    expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null },
  };
  let runs: FakeRunStore, svc: EvalReportService, t = 0;
  const finished = async (version: number, recall: number) => {
    const r = await runs.insertRunning({
      workspaceId: WS, agentId: 'ag1', agentName: 'Agent', startedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, ++t)),
      config: config(version), datasetVersion: 'b'.repeat(64), cases: [ref],
    });
    await runs.finish(r!.id, { status: 'completed', error: null, finishedAt: new Date(), metrics: m(recall), costUsd: 0.01, tokensIn: 1, tokensOut: 1, durationMs: 1 });
  };

  beforeEach(() => {
    runs = new FakeRunStore(); t = 0;
    const agents = new FakeAgentSource(); agents.add(WS, agent);
    svc = new EvalReportService({ cases: new FakeCaseStore(), runs, agents });
  });

  it('is null with one run and filled with two runs of different recall', async () => {
    await finished(1, 1);
    expect((await svc.listRuns(WS, 'ag1')).callout).toBeNull();
    await finished(2, 0.75);
    const { callout } = await svc.listRuns(WS, 'ag1');
    expect(callout).toMatchObject({ metric: 'recall', delta_pts: -25, base_version: 1, head_version: 2 });
  });
});
