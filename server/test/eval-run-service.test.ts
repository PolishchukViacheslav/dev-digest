import { describe, expect, it } from 'vitest';
import type { Review } from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { EvalRunService } from '../src/modules/eval/application/run-service.js';
import { computeMetrics, deltaPts } from '../src/modules/eval/domain/metrics.js';
import type { EvalAgentConfig, EvalCallContext } from '../src/modules/eval/ports.js';
import { ConfigError } from '../src/platform/errors.js';
import { SECURITY_EVAL_FIXTURES } from '../src/db/seed-eval-fixtures.js';
import { FakeAgentSource, FakeCaseStore, FakeRunStore, SpyLlm, collectBackground } from './helpers/eval-fakes.js';

const WS = 'ws-1';
const AGENT = 'agent-1';

const config = (): EvalAgentConfig => ({
  id: AGENT, name: 'Security Reviewer', model: 'm', enabled: true, version: 4, provider: 'openrouter',
  systemPrompt: 'ORIGINAL-PROMPT', strategy: 'single-pass',
  skills: [{ id: 'sk', name: 'S', version: 7, type: 'rule', body: 'BODY' }],
});

const pathOf = (messages: { content: string }[]): string =>
  /\+\+\+ b\/(\S+)/.exec(messages.map((m) => m.content).join('\n'))![1]!;

const findingFor = (file: string, line: number) => ({
  id: `f-${file}-${line}`, severity: 'WARNING' as const, category: 'security' as const, title: 't',
  file, start_line: line, end_line: line, rationale: 'r', confidence: 0.9,
});

function setup(
  respond: (file: string) => Review | Error | Promise<Review | Error> = () => ({ verdict: 'comment', summary: '', score: 90, findings: [] }),
  caseCount = 3,
  opts: { costUsd?: number | null } = {},
) {
  const cases = new FakeCaseStore();
  const runs = new FakeRunStore();
  const agents = new FakeAgentSource();
  agents.add(WS, config());
  SECURITY_EVAL_FIXTURES.slice(0, caseCount).forEach((f, i) =>
    cases.seed(WS, {
      id: f.id, agent_id: AGENT, skill_id: null, name: f.name, expectation: f.expectation, source: null, notes: 'NOTE',
      created_at: new Date(2026, 0, 1, 0, 0, i).toISOString(), updated_at: '', last_result: null, input: f.input,
    }),
  );
  const llm = new SpyLlm((req) => respond(pathOf(req.messages as { content: string }[])), opts);
  const bg = collectBackground();
  const lines: { obj: Record<string, unknown>; msg: string }[] = [];
  const ctx: EvalCallContext = { correlationId: 'c1', logger: { info: (obj, msg) => void lines.push({ obj, msg }) } };
  let getLlmCalls = 0;
  const service = new EvalRunService({
    cases, runs, agents,
    getLlm: async () => { getLlmCalls++; return llm; },
    parseDiff: parseUnifiedDiff, now: () => new Date(), background: bg.background, verbose: false,
  });
  return { cases, runs, agents, llm, bg, lines, ctx, service, getLlmCalls: () => getLlmCalls };
}

const mustFindFinding = (file: string): Review => {
  const f = SECURITY_EVAL_FIXTURES.find((x) => x.expectation.file === file)!;
  return { verdict: 'comment', summary: '', score: 50, findings: [findingFor(file, f.expectation.start_line)] };
};

describe('EvalRunService', () => {
  it('returns a running 0/N summary, then runs one review per snapshotted case and stores the full record (EP-AC8, AC11)', async () => {
    const t = setup((file) => mustFindFinding(file), 4);
    const summary = await t.service.start(WS, AGENT, t.ctx);
    expect(summary).toMatchObject({ status: 'running', progress: { done: 0, total: 4 } });
    expect(summary.dataset.short).toHaveLength(8);
    await t.bg.flush();
    expect(t.llm.calls).toHaveLength(4);
    const stored = (await t.runs.get(WS, AGENT, summary.id))!;
    expect(stored.summary).toMatchObject({ status: 'completed', progress: { done: 4, total: 4 }, tokens_in: 400, tokens_out: 200 });
    expect(stored.summary.cost_usd).toBeCloseTo(0.004);
    expect(stored.summary.duration_ms).not.toBeNull();
    expect(stored.summary.metrics).toMatchObject({ recall: 1, scored: 4, errored: 0 });
    expect(stored.config).toMatchObject({ agent_version: 4, system_prompt: 'ORIGINAL-PROMPT', skills: [{ id: 'sk', name: 'S', version: 7 }] });
    expect(JSON.stringify(stored.config)).not.toContain('BODY');
    expect(stored.results).toHaveLength(4);
    expect(stored.summary.dataset.version).toBe(summary.dataset.version);
  });

  it('is isolated from edits made after start (EP-AC9)', async () => {
    const t = setup((file) => mustFindFinding(file), 3);
    const summary = await t.service.start(WS, AGENT, t.ctx);
    const first = SECURITY_EVAL_FIXTURES[0]!;
    await t.cases.update(WS, AGENT, first.id, { expectation: { ...first.expectation, start_line: 1, end_line: 1 } }, new Date());
    await t.cases.remove(WS, AGENT, SECURITY_EVAL_FIXTURES[1]!.id);
    const extra = SECURITY_EVAL_FIXTURES[5]!;
    t.cases.seed(WS, { id: 'late', agent_id: AGENT, skill_id: null, name: 'late', expectation: extra.expectation, source: null, notes: null, created_at: '', updated_at: '', last_result: null, input: extra.input });
    ((await t.agents.getConfig(WS, AGENT))!).systemPrompt = 'EDITED';
    await t.bg.flush();
    expect(t.llm.calls).toHaveLength(3);
    const system = t.llm.messages.flat().filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    expect(system).toContain('ORIGINAL-PROMPT');
    expect(system).not.toContain('EDITED');
    const stored = (await t.runs.get(WS, AGENT, summary.id))!;
    expect(stored.results.map((r) => r.case_id).sort()).toEqual(SECURITY_EVAL_FIXTURES.slice(0, 3).map((f) => f.id).sort());
    expect(stored.results.find((r) => r.case_id === first.id)!.expectation.start_line).toBe(first.expectation.start_line);
  });

  it('1 of 3 fails -> completed with errored 1, metrics over 2; all fail -> failed, metrics null (EP-AC23)', async () => {
    const bad = SECURITY_EVAL_FIXTURES[1]!.expectation.file;
    const t = setup((file) => (file === bad ? new Error('boom') : mustFindFinding(file)), 3);
    const s = await t.service.start(WS, AGENT, t.ctx);
    await t.bg.flush();
    const stored = (await t.runs.get(WS, AGENT, s.id))!;
    expect(stored.summary.status).toBe('completed');
    expect(stored.summary.metrics).toMatchObject({ errored: 1, scored: 2 });

    const all = setup(() => new Error('boom'), 3);
    const s2 = await all.service.start(WS, AGENT, all.ctx);
    await all.bg.flush();
    const failed = (await all.runs.get(WS, AGENT, s2.id))!.summary;
    expect(failed).toMatchObject({ status: 'failed', metrics: null, error: 'every case errored', cost_usd: null });
  });

  it('rejects start without cases (422), with a running run (409) and without an API key (500), creating nothing (EP-AC24)', async () => {
    const empty = setup(undefined, 0);
    await expect(empty.service.start(WS, AGENT, empty.ctx)).rejects.toMatchObject({ code: 'no_cases', statusCode: 422 });

    const busy = setup();
    await busy.service.start(WS, AGENT, busy.ctx);
    await expect(busy.service.start(WS, AGENT, busy.ctx)).rejects.toMatchObject({ code: 'run_in_progress', statusCode: 409 });
    await busy.bg.flush();

    const cases = new FakeCaseStore();
    const runs = new FakeRunStore();
    const agents = new FakeAgentSource();
    agents.add(WS, config());
    const f = SECURITY_EVAL_FIXTURES[0]!;
    cases.seed(WS, { id: f.id, agent_id: AGENT, skill_id: null, name: 'n', expectation: f.expectation, source: null, notes: null, created_at: '', updated_at: '', last_result: null, input: f.input });
    const llm = new SpyLlm(() => new Error('never'));
    const bg = collectBackground();
    const svc = new EvalRunService({
      cases, runs, agents, getLlm: async () => { throw new ConfigError('no key'); },
      parseDiff: parseUnifiedDiff, now: () => new Date(), background: bg.background, verbose: false,
    });
    await expect(svc.start(WS, AGENT, { correlationId: 'x' })).rejects.toMatchObject({ code: 'config_error', statusCode: 500 });
    expect(await runs.list(WS, AGENT, 10)).toHaveLength(0);
    expect(llm.calls).toHaveLength(0);
    await expect(new EvalRunService({ cases, runs, agents, getLlm: async () => llm, parseDiff: parseUnifiedDiff, now: () => new Date(), background: bg.background, verbose: false }).start(WS, 'missing', { correlationId: 'x' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('executes at most 3 cases at once', async () => {
    let active = 0;
    let peak = 0;
    const t = setup(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return { verdict: 'comment', summary: '', score: 90, findings: [] };
    }, 8);
    await t.service.start(WS, AGENT, t.ctx);
    await t.bg.flush();
    expect(t.llm.calls).toHaveLength(8);
    expect(peak).toBe(3);
  });

  it('writes exactly one eval.run log line without prompt, diff, PR or finding text; scoring makes no LLM calls (EP-AC14)', async () => {
    const t = setup((file) => mustFindFinding(file), 3);
    const s = await t.service.start(WS, AGENT, t.ctx);
    await t.bg.flush();
    const evalLines = t.lines.filter((l) => l.obj.event === 'eval.run');
    expect(evalLines).toHaveLength(1);
    expect(evalLines[0]!.obj).toMatchObject({ runId: s.id, agentId: AGENT, agentVersion: 4, cases: 3, scored: 3, errored: 0, recall: 1, status: 'completed' });
    const text = JSON.stringify(evalLines[0]);
    for (const secret of ['ORIGINAL-PROMPT', '+++ b/', 'Add user search', 'finding', 'SQL']) expect(text).not.toContain(secret);
    const before = t.llm.calls.length;
    computeMetrics([{ type: 'must_find', status: 'passed', matched: 1, kept: 1, dropped: 0 }]);
    deltaPts(0.5, 0.25);
    await t.runs.list(WS, AGENT, 10);
    expect(t.llm.calls.length).toBe(before);
    expect(before).toBe(3);
  });
});
