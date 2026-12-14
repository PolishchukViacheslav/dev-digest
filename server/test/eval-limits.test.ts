import { describe, expect, it } from 'vitest';
import type { Review } from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { EvalReportService } from '../src/modules/eval/application/report-service.js';
import { EvalRunService } from '../src/modules/eval/application/run-service.js';
import { RUN_CONCURRENCY, RUN_TIMEOUT_MS } from '../src/modules/eval/constants.js';
import type { EvalAgentConfig, EvalOwnerRef } from '../src/modules/eval/ports.js';
import { SECURITY_EVAL_FIXTURES } from '../src/db/seed-eval-fixtures.js';
import { FakeAgentSource, FakeCaseStore, FakeRunStore, SpyLlm, collectBackground } from './helpers/eval-fakes.js';

const WS = 'ws-1';
const AGENT = 'agent-1';
const T0 = new Date('2026-01-01T00:00:00Z').getTime();
const EMPTY: Review = { verdict: 'comment', summary: '', score: 90, findings: [] };

const config = (): EvalAgentConfig => ({
  id: AGENT, name: 'Security Reviewer', model: 'm', enabled: true, version: 1, provider: 'openrouter',
  systemPrompt: 'P', strategy: 'single-pass', skills: [],
});

/** Builds fresh service instances over shared stores; a second call models an API restart. */
function setup(opts: {
  caseCount?: number;
  costUsd?: number | null;
  respond?: () => Review | Promise<Review>;
  caseTimeoutMs?: number;
  dropBackground?: boolean;
} = {}) {
  const cases = new FakeCaseStore();
  const runs = new FakeRunStore();
  const agents = new FakeAgentSource();
  agents.add(WS, config());
  SECURITY_EVAL_FIXTURES.slice(0, opts.caseCount ?? 8).forEach((f, i) =>
    cases.seed(WS, {
      id: f.id, agent_id: AGENT, skill_id: null, name: f.name, expectation: f.expectation, source: null, notes: null,
      created_at: new Date(2026, 0, 1, 0, 0, i).toISOString(), updated_at: '', last_result: null, input: f.input,
    }),
  );
  const llm = new SpyLlm(() => (opts.respond ? opts.respond() : EMPTY), {
    costUsd: opts.costUsd === undefined ? 0.001 : opts.costUsd,
  });
  const bg = collectBackground();
  const clock = { ms: T0 };
  const now = () => new Date(clock.ms);
  const reconcileStale = (ws: string, agentId: EvalOwnerRef) =>
    runs.finishStale(ws, agentId, new Date(clock.ms - RUN_TIMEOUT_MS));
  const build = () => ({
    run: new EvalRunService({
      cases, runs, agents, getLlm: async () => llm, parseDiff: parseUnifiedDiff, now,
      background: opts.dropBackground ? () => undefined : bg.background, verbose: false, reconcileStale,
      ...(opts.caseTimeoutMs !== undefined ? { caseTimeoutMs: opts.caseTimeoutMs } : {}),
    }),
    report: new EvalReportService({ cases, runs, agents, reconcileStale }),
  });
  return { cases, runs, llm, bg, clock, build, ctx: { correlationId: 'c1' } };
}

describe('run cost cap (EP-AC25)', () => {
  it('known cost reaching $1.00 starts no further case; unstarted cases are errored budget_exceeded', async () => {
    const s = setup({ costUsd: 1 });
    const { run } = s.build();
    const summary = await run.start(WS, AGENT, s.ctx);
    await s.bg.flush();
    const stored = (await s.runs.get(WS, AGENT, summary.id))!;
    // The three cases already in flight finish; nothing else reaches the model.
    expect(s.llm.calls).toHaveLength(RUN_CONCURRENCY);
    const budget = stored.results.filter((r) => r.error === 'budget_exceeded');
    expect(budget).toHaveLength(8 - RUN_CONCURRENCY);
    expect(budget.every((r) => r.status === 'errored' && r.tokens_in === 0)).toBe(true);
    expect(stored.results).toHaveLength(8);
    expect(stored.summary.status).toBe('completed');
    expect(stored.summary.cost_usd).toBe(RUN_CONCURRENCY);
  });

  it('an unknown cost does not count toward the cap', async () => {
    const s = setup({ costUsd: null });
    const { run } = s.build();
    const summary = await run.start(WS, AGENT, s.ctx);
    await s.bg.flush();
    const stored = (await s.runs.get(WS, AGENT, summary.id))!;
    expect(s.llm.calls).toHaveLength(8);
    expect(stored.results.some((r) => r.error === 'budget_exceeded')).toBe(false);
    expect(stored.summary.cost_usd).toBeNull();
  });
});

describe('run timeout and stale-run reaping (EP-AC26)', () => {
  it('a run still running 15 min after start (fake clock) is finished on the next read, unfinished cases run_timeout', async () => {
    const s = setup({ dropBackground: true, caseCount: 3 });
    const { run, report } = s.build();
    const summary = await run.start(WS, AGENT, s.ctx);
    // One case finished before the run stalled.
    const first = SECURITY_EVAL_FIXTURES[0]!;
    await s.runs.appendResult(summary.id, {
      case_id: first.id, case_name: first.name, expectation: first.expectation, status: 'passed', error: null,
      findings: [], dropped: [], tokens_in: 1, tokens_out: 1, cost_usd: 0.01, duration_ms: 1,
    });

    s.clock.ms = T0 + RUN_TIMEOUT_MS - 1;
    expect((await report.listRuns(WS, AGENT)).runs[0]!.status).toBe('running');

    s.clock.ms = T0 + RUN_TIMEOUT_MS;
    const { runs } = await report.listRuns(WS, AGENT);
    expect(runs[0]!.status).toBe('completed');
    expect(runs[0]!.metrics?.errored).toBe(2);
    const detail = await report.getRun(WS, AGENT, summary.id);
    expect(detail.results.filter((r) => r.error === 'run_timeout')).toHaveLength(2);
    expect(detail.results).toHaveLength(3);
    expect(detail.finished_at).not.toBeNull();
  });

  it('a run orphaned by a restart (new service instance) is finished on the next read', async () => {
    const s = setup({ dropBackground: true, caseCount: 3 });
    const summary = await s.build().run.start(WS, AGENT, s.ctx);
    s.clock.ms = T0 + RUN_TIMEOUT_MS + 60_000;

    const restarted = s.build(); // fresh instances, same database
    const detail = await restarted.report.getRun(WS, AGENT, summary.id);
    expect(detail.status).toBe('failed'); // nothing had finished: every case run_timeout
    expect(detail.results.every((r) => r.error === 'run_timeout')).toBe(true);
    expect(detail.metrics).toBeNull();

    // start() reaps too: a new run is accepted although the old row said "running".
    const s2 = setup({ dropBackground: true, caseCount: 3 });
    const first = await s2.build().run.start(WS, AGENT, s2.ctx);
    s2.clock.ms = T0 + RUN_TIMEOUT_MS;
    const second = await s2.build().run.start(WS, AGENT, s2.ctx);
    expect(second.id).not.toBe(first.id);
    expect((await s2.runs.get(WS, AGENT, first.id))!.summary.status).toBe('failed');
  });

  it('a live run whose deadline passes starts no further case; the remaining cases are run_timeout', async () => {
    const box: { clock?: { ms: number } } = {};
    const s = setup({
      caseCount: 6,
      respond: () => {
        if (box.clock) box.clock.ms = T0 + RUN_TIMEOUT_MS; // the clock jumps while the first cases are in flight
        return EMPTY;
      },
    });
    box.clock = s.clock;
    const summary = await s.build().run.start(WS, AGENT, s.ctx);
    await s.bg.flush();
    const stored = (await s.runs.get(WS, AGENT, summary.id))!;
    const started = s.llm.calls.length; // cases already taken before the clock jumped
    expect(started).toBeGreaterThanOrEqual(1);
    expect(started).toBeLessThan(6);
    expect(stored.results.filter((r) => r.error === 'run_timeout')).toHaveLength(6 - started);
    expect(stored.summary.status).toBe('completed');
  });
});

describe('worker slots (security item 2)', () => {
  it('no more than RUN_CONCURRENCY model calls are in flight while cases time out', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const s = setup({
      caseCount: 8,
      caseTimeoutMs: 20,
      respond: async () => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 30)); // outlives the 20 ms case timeout, settles inside the grace
        inFlight--;
        return EMPTY;
      },
    });
    const summary = await s.build().run.start(WS, AGENT, s.ctx);
    await s.bg.flush();
    const stored = (await s.runs.get(WS, AGENT, summary.id))!;
    expect(s.llm.calls).toHaveLength(8);
    expect(maxInFlight).toBeLessThanOrEqual(RUN_CONCURRENCY);
    expect(stored.results.every((r) => r.error === 'timeout')).toBe(true);
    expect(stored.summary.status).toBe('failed');
  });
});
