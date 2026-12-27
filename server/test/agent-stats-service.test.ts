// Covers (service over an in-memory StatsStore, Date frozen at a fixed instant):
// - CI-AC26 / Q5: accept rate = accepted / (accepted + dismissed) over studio-triaged findings only;
//   CI findings count in totals and as untriaged, never in the denominator; null at denominator 0
// - APD-AC5 / E2: the previous span has the window's length; previous average cost and accept rate come from it
// - APD-AC19 / E5: six equal severity parts of the window; top skills / memory as shares of the window's runs;
//   a past custom range leaves out later runs and findings; run history and last run stay inside the window
// - APD-AC18: the stats response and the agent's performance row come from one aggregation, field by field
// - APD-AC9 / CI-AC32: runs_total = Σ rows + deleted_agent_runs; totals pool deleted agents' findings;
//   unknown costs are counted, never $0
// - CI-AC33 / Q22: CI runs join the (repository, PR) task sets; idle agents are left out of the caveat
// - responses validate against the AgentStats / AgentPerformance contracts; unknown agent → 404
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AgentStats, AgentPerformance } from '@devdigest/shared';
import { AgentStatsService } from '../src/modules/agent-stats/service.js';
import { parseStatsWindow, type RawWindowQuery } from '../src/modules/agent-stats/domain/window.js';
import type {
  StatsAgent,
  StatsFinding,
  StatsRun,
  StatsRunQuery,
  StatsStore,
  UsageCount,
} from '../src/modules/agent-stats/ports.js';
import { NotFoundError } from '../src/platform/errors.js';

// Fixed clock: Sunday 2026-12-20 12:00 UTC. The 30-day window starts 2026-11-21 00:00 UTC and ends now;
// the previous span (same elapsed length) starts 2026-10-22 12:00 UTC.
const NOW = new Date('2026-12-20T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
// one hour before the frozen request time (a run exactly at the exclusive end is not in the window)
const HOUR_AGO = new Date(NOW.getTime() - 3_600_000);

let seq = 0;
const run = (over: Partial<StatsRun> = {}): StatsRun => ({
  runId: `r${++seq}`,
  agentId: 'a1',
  source: 'local',
  status: 'done',
  repo: 'acme/w',
  prNumber: 1,
  model: 'm-1',
  costUsd: null,
  costSource: null,
  durationMs: null,
  tokensIn: null,
  tokensOut: null,
  findingsCount: null,
  ranAt: daysAgo(1),
  ...over,
});

const finding = (over: Partial<StatsFinding> = {}): StatsFinding => ({
  agentId: 'a1',
  source: 'studio',
  severity: 'WARNING',
  category: 'bug',
  at: daysAgo(1),
  acceptedAt: null,
  dismissedAt: null,
  ...over,
});

interface FakeData {
  agents?: StatsAgent[];
  runs?: StatsRun[];
  findings?: StatsFinding[];
  skills?: UsageCount[];
  memory?: UsageCount[];
}

/** In-memory StatsStore honouring the port's filters (agent, since, not running, newest first). */
class FakeStatsStore implements StatsStore {
  constructor(private data: FakeData) {}
  private get agents() {
    return this.data.agents ?? [{ id: 'a1', name: 'Security', enabled: true }];
  }
  private runsOf(agentId?: string) {
    return [...(this.data.runs ?? [])]
      .filter((r) => r.status !== 'running' && (agentId === undefined || r.agentId === agentId))
      .sort((a, b) => b.ranAt.getTime() - a.ranAt.getTime());
  }
  async findAgent(_ws: string, agentId: string) {
    return this.agents.find((a) => a.id === agentId) ?? null;
  }
  async listAgents() {
    return this.agents;
  }
  async listRuns(_ws: string, q: StatsRunQuery) {
    return this.runsOf(q.agentId).filter((r) => r.ranAt >= q.since && r.ranAt < q.until);
  }
  async listFindings(_ws: string, q: StatsRunQuery) {
    return (this.data.findings ?? []).filter((f) => f.at >= q.since && f.at < q.until && (q.agentId === undefined || f.agentId === q.agentId));
  }
  async earliestRunAt(_ws: string, agentId?: string) {
    const all = this.runsOf(agentId);
    return all.at(-1)?.ranAt ?? null;
  }
  async skillUsage() {
    return this.data.skills ?? [];
  }
  async memoryUsage() {
    return this.data.memory ?? [];
  }
}

const service = (data: FakeData) => new AgentStatsService({ store: new FakeStatsStore(data) });

/** The route's job: resolve the query against the frozen clock. */
const win = (q: RawWindowQuery = { days: '30' }) => parseStatsWindow(q, new Date());

beforeEach(() => {
  // freeze only Date: timers stay real
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AgentStatsService.stats', () => {
  it('counts accepted, dismissed and untriaged findings and computes the accept rate (CI-AC26)', async () => {
    const findings = [
      ...Array.from({ length: 3 }, () => finding({ acceptedAt: daysAgo(1) })),
      finding({ dismissedAt: daysAgo(1) }),
      finding({ acceptedAt: daysAgo(1), dismissedAt: daysAgo(1) }), // triaged both ways: counts once, as accepted
      finding(),
      finding(),
    ];
    const stats = await service({ findings }).stats('ws', 'a1', win());

    // accepted 4, dismissed 1, untriaged 2 => 4 / (4 + 1)
    expect(stats).toMatchObject({ accepted: 4, dismissed: 1, pending: 2, findings_total: 7 });
    expect(stats.accept_rate).toBeCloseTo(0.8, 10);
    // the three counts partition the findings
    expect(stats.accepted + stats.dismissed + stats.pending).toBe(stats.findings_total);
  });

  it('keeps CI findings out of the accept-rate denominator but counts them as findings (Q5)', async () => {
    const findings = [
      finding({ acceptedAt: daysAgo(1) }),
      finding({ dismissedAt: daysAgo(1) }),
      finding({ source: 'ci', severity: 'CRITICAL', category: 'security' }),
      finding({ source: 'ci', severity: 'CRITICAL', category: 'security' }),
    ];
    const stats = await service({ findings }).stats('ws', 'a1', win());

    // only the two studio-triaged findings form the rate: 1 / 2
    expect(stats.accept_rate).toBe(0.5);
    // the CI findings are in the totals, the severity and category counts, and are untriaged
    expect(stats).toMatchObject({ findings_total: 4, pending: 2 });
    expect(stats.findings_by_severity).toEqual({ CRITICAL: 2, WARNING: 2, SUGGESTION: 0 });
    expect(stats.findings_by_category).toEqual([
      { category: 'bug', count: 2 },
      { category: 'security', count: 2 },
    ]);
  });

  it('has accept_rate null (not 0) when nothing was triaged, and flags a small sample', async () => {
    const stats = await service({ findings: [finding(), finding({ source: 'ci' })] }).stats('ws', 'a1', win());
    // no studio-triaged finding => "—", not 0%
    expect(stats.accept_rate).toBeNull();
    expect(stats.dismiss_rate).toBeNull();
    expect(stats.small_sample).toBe(true);
  });

  it('reports the previous span average cost and accept rate for the deltas (APD-AC5)', async () => {
    const runs = [
      run({ costUsd: 0.2, ranAt: daysAgo(2) }),
      run({ costUsd: 0.4, ranAt: daysAgo(3), source: 'ci' }),
      run({ costUsd: null, ranAt: daysAgo(4) }),
      // previous span: 2026-10-22 12:00 .. 2026-11-21 00:00
      run({ costUsd: 1, ranAt: daysAgo(35) }),
      run({ costUsd: 3, ranAt: daysAgo(50), source: 'ci' }),
      // older than both spans: ignored
      run({ costUsd: 100, ranAt: daysAgo(70) }),
    ];
    const findings = [
      finding({ at: daysAgo(2), acceptedAt: daysAgo(2) }),
      // previous span findings, triaged then
      finding({ at: daysAgo(40), acceptedAt: daysAgo(40) }),
      finding({ at: daysAgo(40), dismissedAt: daysAgo(40) }),
      finding({ at: daysAgo(41), dismissedAt: daysAgo(41) }),
      finding({ at: daysAgo(41), dismissedAt: daysAgo(41) }),
    ];
    const stats = await service({ runs, findings }).stats('ws', 'a1', win());

    // current: known costs 0.2 and 0.4 average 0.3 (the unknown one is not $0); previous: (1 + 3) / 2
    expect(stats.avg_cost_usd).toBeCloseTo(0.3, 10);
    expect(stats.avg_cost_prev_usd).toBeCloseTo(2, 10);
    // current accept rate 1/1; previous 1 accepted of 4 triaged
    expect(stats.accept_rate).toBe(1);
    expect(stats.accept_rate_prev).toBe(0.25);
    // runs count local and CI together, split by source; the window is echoed
    expect(stats).toMatchObject({ runs: 3, runs_local: 2, runs_ci: 1, window_days: 30 });
    expect(stats.window).toMatchObject({ days: 30, previous_start: '2026-10-22T12:00:00.000Z', ends_now: true });
  });

  it('splits the window into six equal severity parts, oldest first (APD-AC19, E5)', async () => {
    const findings = [
      finding({ severity: 'CRITICAL', at: HOUR_AGO }), // part 6 (Dec 16 – Dec 21), in progress
      finding({ severity: 'WARNING', at: new Date('2026-12-16T00:00:00Z') }), // first instant of part 6
      finding({ severity: 'WARNING', at: new Date('2026-12-15T23:59:59Z'), source: 'ci' }), // part 5
      finding({ severity: 'SUGGESTION', at: new Date('2026-11-21T08:00:00Z') }), // part 1
      finding({ severity: 'CRITICAL', at: new Date('2026-11-20T23:00:00Z') }), // before the window: not drawn
    ];
    const stats = await service({ findings }).stats('ws', 'a1', win());

    // 30 nominal days (Nov 21 .. Dec 21) = six parts of 5 days
    expect(stats.findings_by_bucket.map((b) => b.start.slice(0, 10))).toEqual([
      '2026-11-21',
      '2026-11-26',
      '2026-12-01',
      '2026-12-06',
      '2026-12-11',
      '2026-12-16',
    ]);
    expect(stats.findings_by_bucket.map((b) => [b.CRITICAL, b.WARNING, b.SUGGESTION])).toEqual([
      [0, 0, 1],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ]);
    // the part containing now is in progress, none is upcoming
    expect(stats.findings_by_bucket.map((b) => b.in_progress)).toEqual([false, false, false, false, false, true]);
    expect(stats.findings_by_bucket.some((b) => b.upcoming)).toBe(false);
  });

  it('lists top skills and memory as shares of the window runs, with the memory text (APD-AC19)', async () => {
    const runs = [run(), run(), run(), run()];
    const longText = `Use parameterised queries ${'x'.repeat(200)}`;
    const stats = await service({
      runs,
      skills: [
        { label: 'sql', runs: 4 },
        { label: 'auth', runs: 1 },
      ],
      memory: [
        { label: longText, runs: 2 },
        { label: 'Prefer small PRs', runs: 1 },
      ],
    }).stats('ws', 'a1', win());

    // a skill every run used has share 1; shares are runs-with-skill / runs
    expect(stats.top_skills).toEqual([
      { name: 'sql', share: 1 },
      { name: 'auth', share: 0.25 },
    ]);
    // memory entries carry their text (≤ 120 chars), never undefined
    expect(stats.top_memory).toEqual([
      { text: longText.slice(0, 120), share: 0.5 },
      { text: 'Prefer small PRs', share: 0.25 },
    ]);
  });

  it('run history and last run stay inside the window', async () => {
    const runs = [
      ...Array.from({ length: 22 }, (_, i) => run({ ranAt: daysAgo(2 + i), costUsd: 0.1, tokensIn: 10, tokensOut: 5 })),
      run({ runId: 'ci-1', source: 'ci', repo: 'acme/ci', prNumber: 77, ranAt: daysAgo(1), findingsCount: 3 }),
      run({ runId: 'old', ranAt: daysAgo(200) }),
    ];
    const stats = await service({ runs }).stats('ws', 'a1', win());

    // 20 rows, newest first, the CI run on top with its repository and PR number
    expect(stats.run_history).toHaveLength(20);
    expect(stats.run_history[0]).toMatchObject({
      run_id: 'ci-1',
      source: 'ci',
      repo: 'acme/ci',
      pr_number: 77,
      findings_count: 3,
      tokens: null,
      cost_source: null,
    });
    // a known cost with no stored source is "unrecorded"
    expect(stats.run_history[1]).toMatchObject({ source: 'local', pr_number: 1, tokens: 15, cost_usd: 0.1, cost_source: 'unrecorded' });
    expect(stats.last_run_at).toBe(daysAgo(1).toISOString());

    // a past custom range: later runs are not history and not the last run
    const past = await service({ runs }).stats('ws', 'a1', win({ from: '2026-11-25', to: '2026-11-30' }));
    expect(past.window).toMatchObject({ kind: 'custom', days: 6, ends_now: false });
    expect(past.run_history.every((r) => r.ran_at >= '2026-11-25T00:00:00.000Z' && r.ran_at < '2026-12-01T00:00:00.000Z')).toBe(true);
    expect(past.last_run_at).toBe(past.run_history[0]!.ran_at);
    expect(past.runs).toBe(past.run_history.length);
    // the earliest stored run is of any age, for "No data before …"
    expect(past.data_since).toBe(daysAgo(200).toISOString());
  });

  it('a past custom range leaves out later runs, findings, skills and memory counts of the window', async () => {
    const runs = [run({ ranAt: new Date('2026-12-05T10:00:00Z') }), run({ ranAt: new Date('2026-12-15T10:00:00Z') })];
    const findings = [
      finding({ at: new Date('2026-12-05T10:00:00Z'), acceptedAt: daysAgo(1) }),
      finding({ at: new Date('2026-12-15T10:00:00Z') }),
    ];
    const stats = await service({ runs, findings }).stats('ws', 'a1', win({ from: '2026-12-01', to: '2026-12-10' }));

    // one run and one finding fall inside Dec 1 .. Dec 10; their triage counts as it stands now
    expect(stats).toMatchObject({ runs: 1, findings_total: 1, accepted: 1, pending: 0 });
    // runs per bucket: ten days, the run on Dec 5
    expect(stats.runs_series).toHaveLength(10);
    expect(stats.runs_series[4]).toEqual({ start: '2026-12-05T00:00:00.000Z', value: 1 });
  });

  it('counts tasks over local and CI runs and fills the runs series over the window (APD-AC19)', async () => {
    const runs = [
      run({ repo: 'acme/w', prNumber: 1, ranAt: HOUR_AGO }),
      run({ repo: 'acme/w', prNumber: 1, source: 'ci', ranAt: HOUR_AGO }), // same task reviewed in CI
      run({ repo: 'acme/w', prNumber: 2, source: 'ci', ranAt: daysAgo(3) }),
      run({ repo: null, prNumber: null, ranAt: daysAgo(3) }), // unknown task
    ];
    const stats = await service({ runs }).stats('ws', 'a1', win());

    // acme/w#1 and acme/w#2
    expect(stats.task_count).toBe(2);
    // 30 UTC days ending today, two runs today and two three days ago
    expect(stats.runs_series).toHaveLength(30);
    expect(stats.runs_series.at(-1)).toEqual({ start: '2026-12-20T00:00:00.000Z', value: 2 });
    expect(stats.runs_series.at(-4)).toEqual({ start: '2026-12-17T00:00:00.000Z', value: 2 });
  });

  it('responses validate against AgentStats, with the cost summary and its provenance', async () => {
    const stats = await service({
      runs: [
        run({ costUsd: 0.5, costSource: 'provider', durationMs: 1000, tokensIn: 10, tokensOut: 5 }),
        run({ source: 'ci', prNumber: 9, costUsd: 0.25, costSource: 'estimate' }),
        run({ costUsd: null }),
      ],
      findings: [finding({ acceptedAt: daysAgo(1) }), finding({ source: 'ci' })],
      skills: [{ label: 'sql', runs: 2 }],
      memory: [{ label: 'note', runs: 1 }],
    }).stats('ws', 'a1', win());

    const parsed = AgentStats.safeParse(stats);
    // every field matches the shared contract
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
    // the legacy fields equal the summary, which is mixed with one run without cost
    expect(stats.cost).toMatchObject({ basis: 'mixed', total_usd: 0.75, billed_usd: 0.5, estimated_usd: 0.25, runs_without_cost: 1 });
    expect(stats.total_cost_usd).toBe(stats.cost.total_usd);
    expect(stats.avg_cost_usd).toBe(stats.cost.avg_usd);
  });

  it('refuses an unknown agent with a 404 error', async () => {
    // the agent is not in the workspace
    await expect(service({}).stats('ws', 'missing', win())).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('AgentStatsService.performance', () => {
  const agents: StatsAgent[] = [
    { id: 'a', name: 'A', enabled: true },
    { id: 'b', name: 'B', enabled: true },
    { id: 'idle', name: 'Idle', enabled: false },
  ];

  it('flags agents that reviewed different tasks, counting CI runs as tasks (CI-AC33)', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', repo: 'acme/w', prNumber: 1 }),
        run({ agentId: 'a', repo: 'acme/w', prNumber: 2, source: 'ci' }),
        run({ agentId: 'b', repo: 'acme/w', prNumber: 2 }),
      ],
    }).performance('ws', win());

    // A reviewed {1, 2} (2 in CI), B reviewed {2}: one shared task, not comparable; the idle agent is not compared
    expect(perf).toMatchObject({ comparable: false, shared_task_count: 1 });
    const byId = Object.fromEntries(perf.agents.map((a) => [a.agent_id, a]));
    // each row carries its own task count for the caveat
    expect(byId.a).toMatchObject({ task_count: 2, runs: 2, runs_local: 1, runs_ci: 1 });
    expect(byId.b).toMatchObject({ task_count: 1 });
    expect(byId.idle).toMatchObject({ task_count: 0, runs: 0, last_run_at: null });
  });

  it('is comparable when a CI review and a local review cover the same tasks (CI-AC33)', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', repo: 'acme/w', prNumber: 5, source: 'ci' }),
        run({ agentId: 'b', repo: 'acme/w', prNumber: 5 }),
      ],
    }).performance('ws', win());

    // same (repository, PR) task set => no caveat; the idle agent does not break it
    expect(perf).toMatchObject({ comparable: true, shared_task_count: 1 });
  });

  it('gives each agent its own accept rate and pools the overall rate over studio findings (CI-AC26, Q5, E8)', async () => {
    const perf = await service({
      agents,
      findings: [
        ...Array.from({ length: 3 }, () => finding({ agentId: 'a', acceptedAt: daysAgo(1) })),
        finding({ agentId: 'a', dismissedAt: daysAgo(1) }),
        finding({ agentId: 'a', source: 'ci' }),
        finding({ agentId: 'b' }),
        finding({ agentId: 'b', at: daysAgo(40), dismissedAt: daysAgo(40) }), // previous span
      ],
    }).performance('ws', win());
    const byId = Object.fromEntries(perf.agents.map((a) => [a.agent_id, a]));

    // A: 3 of 4 studio-triaged; its CI finding is untriaged
    expect(byId.a).toMatchObject({ accept_rate: 0.75, accepted: 3, dismissed: 1, pending: 1, small_sample: true });
    // B triaged nothing in the window, so its rate is "—"; its previous rate is 0 of 1
    expect(byId.b!.accept_rate).toBeNull();
    expect(byId.b!.accept_rate_prev).toBe(0);
    expect(byId.b!.decided_prev).toBe(1);
    // pooled over studio findings: 3 accepted of 4 decided; undecided = B's one studio finding
    expect(perf.totals).toEqual({ accepted: 3, dismissed: 1, undecided: 1, decided: 4, accept_rate: 0.75, small_sample: true });
    expect(perf.accept_rate_avg).toBe(perf.totals.accept_rate);
    // agents are listed by name; the client sorts
    expect(perf.agents.map((a) => a.agent_id)).toEqual(['a', 'b', 'idle']);
  });

  it('runs_total = Σ rows + deleted_agent_runs; totals pool deleted agents\' findings; unknown costs are counted', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', model: 'm-1', costUsd: 1.5, costSource: 'provider' }),
        run({ agentId: null, model: 'm-1', costUsd: 0.25, source: 'ci' }), // agent deleted, source not recorded
        run({ agentId: 'gone', model: 'm-2', costUsd: 0.25, costSource: 'estimate' }), // id of an agent no longer listed
        run({ agentId: 'b', model: null, costUsd: 0.5, costSource: 'provider' }),
        run({ agentId: 'b', costUsd: null }),
        run({ agentId: null, costUsd: null }),
      ],
      findings: [
        finding({ agentId: 'a', acceptedAt: daysAgo(1) }),
        finding({ agentId: null, dismissedAt: daysAgo(1) }), // deleted agent's finding
      ],
    }).performance('ws', win());

    // 6 runs: 3 on rows (a: 1, b: 2) + 3 of deleted agents
    expect(perf).toMatchObject({ runs_total: 6, deleted_agent_runs: 3, agent_count: 3 });
    expect(perf.agents.reduce((n, a) => n + a.runs, 0) + perf.deleted_agent_runs).toBe(perf.runs_total);
    // totals pool every studio finding, the deleted agent's included
    expect(perf.totals).toMatchObject({ accepted: 1, dismissed: 1, decided: 2, accept_rate: 0.5 });
    // one "Deleted agent" slice holds every run without a live agent, with its billed/estimated split
    expect(perf.cost_by_agent).toEqual([
      { agent_id: 'a', label: 'A', usd: 1.5, billed_usd: 1.5, estimated_usd: 0 },
      { agent_id: 'b', label: 'B', usd: 0.5, billed_usd: 0.5, estimated_usd: 0 },
      { agent_id: null, label: 'Deleted agent', usd: 0.5, billed_usd: 0, estimated_usd: 0.5 },
    ]);
    expect(perf.cost_by_model.map((m) => [m.label, m.usd])).toEqual([
      ['m-1', 1.75],
      ['Unknown model', 0.5],
      ['m-2', 0.25],
    ]);
    // unknown costs are counted, never $0; the totals equal the cost summary and both breakdowns
    expect(perf.cost).toMatchObject({ basis: 'mixed', total_usd: 2.5, billed_usd: 2, estimated_usd: 0.5, runs_without_cost: 2 });
    expect(perf).toMatchObject({ cost_total_usd: 2.5, cost_unknown_runs: 2 });
    expect(perf.cost_by_agent.reduce((n, s) => n + s.usd, 0)).toBeCloseTo(2.5, 12);
    expect(perf.cost_by_model.reduce((n, s) => n + s.usd, 0)).toBeCloseTo(2.5, 12);
  });

  it('compares total cost and per-agent rows with the previous span of the same length (APD-AC5)', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', costUsd: 1, ranAt: daysAgo(2), durationMs: 1000 }),
        run({ agentId: 'a', costUsd: 3, ranAt: daysAgo(6), durationMs: 3000 }),
        run({ agentId: 'a', costUsd: 5, ranAt: daysAgo(8) }), // previous 7-day span
        run({ agentId: 'b', costUsd: 2, ranAt: daysAgo(13) }), // previous 7-day span
        run({ agentId: 'b', costUsd: 9, ranAt: daysAgo(20) }), // older than both
      ],
    }).performance('ws', win({ days: '7' }));
    const a = perf.agents.find((x) => x.agent_id === 'a')!;

    // 7-day window: A's two runs; previous span (Dec 7 12:00 .. Dec 14): 5 + 2
    expect(perf).toMatchObject({ window_days: 7, runs_total: 2 });
    expect(perf.cost_total_usd).toBe(4);
    expect(perf.cost_total_prev_usd).toBe(7);
    expect(perf.runs_series).toHaveLength(7);
    // the row: average cost and duration, previous average cost, last run, newest runs first
    expect(a).toMatchObject({ avg_cost_usd: 2, avg_duration_ms: 2000, cost_usd_prev: 5 });
    expect(a.last_run_at).toBe(daysAgo(2).toISOString());
    expect(a.recent.map((r) => r.cost_usd)).toEqual([1, 3]);
    // the most active agent is A, with its decided counts for the card
    expect(perf.most_active_agent).toMatchObject({ agent_id: 'a', runs: 2, accepted: 0, dismissed: 0, accept_rate: null, small_sample: true });
  });

  it('stats and the agent\'s performance row come from one aggregation and match field by field (APD-AC18)', async () => {
    const data: FakeData = {
      agents,
      runs: [
        run({ agentId: 'a', costUsd: 1, costSource: 'provider', durationMs: 1000, ranAt: daysAgo(2) }),
        run({ agentId: 'a', costUsd: 0.5, costSource: null, durationMs: 3000, ranAt: daysAgo(4), source: 'ci', prNumber: 2 }),
        run({ agentId: 'a', costUsd: null, ranAt: daysAgo(5) }),
        run({ agentId: 'a', costUsd: 2, costSource: 'estimate', ranAt: daysAgo(40) }), // previous span
        run({ agentId: 'b', costUsd: 0.1, costSource: 'provider', ranAt: daysAgo(1) }),
      ],
      findings: [
        finding({ agentId: 'a', acceptedAt: daysAgo(1) }),
        finding({ agentId: 'a', dismissedAt: daysAgo(1) }),
        finding({ agentId: 'a', source: 'ci' }),
        finding({ agentId: 'a', at: daysAgo(40), acceptedAt: daysAgo(40) }),
        finding({ agentId: 'b' }),
      ],
    };
    for (const query of [{ days: '30' }, { days: '7' }, { days: '1' }, { from: '2026-11-10', to: '2026-12-10' }]) {
      const w = win(query);
      const perf = await service(data).performance('ws', w);
      for (const agent of agents) {
        const stats = await service(data).stats('ws', agent.id, w);
        const row = perf.agents.find((r) => r.agent_id === agent.id)!;
        // the same figures under their row names, for every agent and window
        expect({ query, agent: agent.id, fields: {
          runs: row.runs, runs_local: row.runs_local, runs_ci: row.runs_ci, avg_cost_usd: row.avg_cost_usd,
          avg_duration_ms: row.avg_duration_ms, cost: row.cost, accepted: row.accepted, dismissed: row.dismissed,
          pending: row.pending, accept_rate: row.accept_rate, accept_rate_prev: row.accept_rate_prev,
          cost_usd_prev: row.cost_usd_prev, small_sample: row.small_sample, task_count: row.task_count,
          last_run_at: row.last_run_at,
        } }).toEqual({ query, agent: agent.id, fields: {
          runs: stats.runs, runs_local: stats.runs_local, runs_ci: stats.runs_ci, avg_cost_usd: stats.avg_cost_usd,
          avg_duration_ms: stats.avg_latency_ms, cost: stats.cost, accepted: stats.accepted, dismissed: stats.dismissed,
          pending: stats.pending, accept_rate: stats.accept_rate, accept_rate_prev: stats.accept_rate_prev,
          cost_usd_prev: stats.avg_cost_prev_usd, small_sample: stats.small_sample, task_count: stats.task_count,
          last_run_at: stats.last_run_at,
        } });
        // both screens echo the same resolved window
        expect(stats.window).toEqual(perf.window);
      }
    }
  });

  it('has no most-active agent and null totals when nothing ran, and validates against the contract', async () => {
    const perf = await service({ agents }).performance('ws', win());

    // no runs: no most-active agent, unknown (not $0) totals, trivially comparable, no data_since
    expect(perf).toMatchObject({
      most_active_agent: null,
      cost_total_usd: null,
      cost_total_prev_usd: null,
      comparable: true,
      data_since: null,
      runs_total: 0,
    });
    expect(perf.cost).toMatchObject({ basis: 'none', total_usd: null, avg_usd: null });
    const parsed = AgentPerformance.safeParse(perf);
    // the response matches the shared contract
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  });
});
