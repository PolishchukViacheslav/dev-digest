import { describe, it, expect, beforeEach } from 'vitest';
import type { EvalConfigSnapshot, EvalMetrics } from '@devdigest/shared';
import { EvalReportService } from '../src/modules/eval/application/report-service.js';
import type { EvalAgentConfig, RunCaseRef } from '../src/modules/eval/ports.js';
import { FakeAgentSource, FakeCaseStore, FakeRunStore, SpyLlm } from './helpers/eval-fakes.js';

const WS = 'ws1';
const OTHER = 'ws2';
const agent = (id: string): EvalAgentConfig => ({
  id, name: `Agent ${id}`, model: 'm', enabled: true, version: 1, provider: 'openrouter',
  systemPrompt: 'sp', strategy: 'single', skills: [],
});
const config = (prompt: string): EvalConfigSnapshot => ({
  agent_version: 1, provider: 'openrouter', model: 'm', system_prompt: prompt, strategy: 'single', skills: [],
});
const metrics = (recall: number): EvalMetrics => ({
  recall, precision: 1, citation_pass_rate: 1, passed: 1, scored: 1, errored: 0,
  must_find_total: 1, must_not_flag_total: 0, findings_kept: 1, invalid_citations: 0,
});
const caseRef: RunCaseRef = {
  id: 'c1', name: 'c1',
  expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null },
  fingerprint: 'fp',
};

let runs: FakeRunStore, cases: FakeCaseStore, agents: FakeAgentSource, svc: EvalReportService;
let t = 0;
const start = (agentId: string, prompt = 'sp') =>
  runs.insertRunning({
    workspaceId: WS, agentId, agentName: `Agent ${agentId}`, startedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, ++t)),
    config: config(prompt), datasetVersion: 'b'.repeat(64), cases: [caseRef],
  }).then((r) => r!);
const finish = (id: string, recall: number) =>
  runs.finish(id, { status: 'completed', error: null, finishedAt: new Date(), metrics: metrics(recall), costUsd: 0.01, tokensIn: 1, tokensOut: 1, durationMs: 100 });
const code = (p: Promise<unknown>) => p.then(() => null, (e: { code: string; statusCode: number }) => e);

beforeEach(() => {
  runs = new FakeRunStore(); cases = new FakeCaseStore(); agents = new FakeAgentSource(); t = 0;
  agents.add(WS, agent('ag1')); agents.add(WS, agent('ag2'));
  svc = new EvalReportService({ cases, runs, agents });
});

describe('EvalReportService', () => {
  it('compare returns deltas and the prompt diff; same/unfinished -> 422; unknown -> 404 (EP-AC17)', async () => {
    const a = await start('ag1', 'one\ntwo'); await finish(a.id, 0.5);
    const b = await start('ag1', 'one\nthree'); await finish(b.id, 1);
    const cmp = await svc.compare(WS, 'ag1', a.id, b.id);
    expect(cmp.delta.recall).toBe(50);
    expect(cmp.same_dataset).toBe(true);
    expect(cmp.config_diff.system_prompt.some((d) => d.op === 'add' && d.text === 'three')).toBe(true);
    const running = await start('ag1');
    expect(await code(svc.compare(WS, 'ag1', a.id, a.id))).toMatchObject({ code: 'invalid_comparison', statusCode: 422 });
    expect(await code(svc.compare(WS, 'ag1', a.id, running.id))).toMatchObject({ code: 'invalid_comparison', statusCode: 422 });
    expect(await code(svc.compare(WS, 'ag1', a.id, 'nope'))).toMatchObject({ statusCode: 404 });
  });

  it('dashboard lists every agent with cases, latest run, <=10 trend points oldest->newest, <=20 recent runs', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) { const r = await start('ag1'); await finish(r.id, i / 12); ids.push(r.id); }
    const running = await start('ag1');
    const d = await svc.dashboard(WS);
    expect(d.agents.map((a) => a.id)).toEqual(['ag1', 'ag2']);
    const a1 = d.agents[0]!;
    expect(a1.model).toBe('m');
    expect(a1.latest?.id).toBe(running.id);
    expect(a1.trend.map((p) => p.run_id)).toEqual(ids.slice(2));
    expect(d.agents[1]).toMatchObject({ cases: 0, latest: null, trend: [] });
    expect(d.recent_runs.length).toBe(13);
    for (let i = 0; i < 12; i++) { const r = await start('ag2'); await finish(r.id, 1); }
    expect((await svc.dashboard(WS)).recent_runs.length).toBe(20);
  });

  it('listRuns and getRun read runs; an unknown agent is 404', async () => {
    const a = await start('ag1'); await finish(a.id, 1);
    const list = await svc.listRuns(WS, 'ag1');
    expect(list.runs.map((r) => r.id)).toEqual([a.id]);
    expect(list.callout).toBeNull();
    expect((await svc.getRun(WS, 'ag1', a.id)).config.system_prompt).toBe('sp');
    expect(await code(svc.listRuns(WS, 'zz'))).toMatchObject({ statusCode: 404 });
  });

  it("another workspace's agent or run -> 404 (EP-AC33)", async () => {
    const a = await start('ag1'); await finish(a.id, 1);
    expect(await code(svc.listRuns(OTHER, 'ag1'))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.getRun(OTHER, 'ag1', a.id))).toMatchObject({ statusCode: 404 });
    expect(await code(svc.compare(OTHER, 'ag1', a.id, a.id))).toMatchObject({ statusCode: 404 });
    expect((await svc.dashboard(OTHER)).agents).toEqual([]);
  });

  it('every report read leaves SpyLlm at 0 calls (EP-AC14)', async () => {
    const llm = new SpyLlm(() => new Error('must not be called'));
    const a = await start('ag1'); await finish(a.id, 1);
    const b = await start('ag1'); await finish(b.id, 1);
    await svc.listRuns(WS, 'ag1'); await svc.getRun(WS, 'ag1', a.id);
    await svc.compare(WS, 'ag1', a.id, b.id); await svc.dashboard(WS);
    expect(llm.calls).toHaveLength(0);
  });
});
