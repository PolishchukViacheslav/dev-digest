// Covers (service over an in-memory StatsStore, fixed clock):
// - CI-AC26 / Q5: accept rate = accepted / (accepted + dismissed) over studio-triaged findings only;
//   CI findings count in totals and as untriaged, never in the denominator; null at denominator 0
// - CI-AC27: previous-period average cost and accept rate (no longer hard-coded null); runs by day over 30 days
// - CI-AC28: six weekly severity bars filled from findings; top skills / memory as share of runs, memory text from
//   the usage label (≤ 120 chars); categories as integer counts
// - CI-AC29 / Q24: run history = the 20 newest runs with source local / ci and the CI PR number
// - CI-AC33 / Q22: CI runs join the (repository, PR) task sets; idle agents are left out of the caveat
// - CI-AC32: a deleted agent's runs form one "Deleted agent" cost slice and count in totals; unknown costs are
//   counted, never $0
// - Q14: the period length drives the window and the previous window
// - responses validate against the AgentStats / AgentPerformance contracts; unknown agent → 404
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AgentStats, AgentPerformance } from '@devdigest/shared';
import { AgentStatsService } from '../src/modules/agent-stats/service.js';
import type {
  StatsAgent,
  StatsFinding,
  StatsRun,
  StatsRunQuery,
  StatsStore,
  UsageCount,
} from '../src/modules/agent-stats/ports.js';
import { NotFoundError } from '../src/platform/errors.js';

// Fixed clock: Sunday 2026-12-20 12:00 UTC. The 30-day period starts 2026-11-21 00:00 UTC,
// the previous one 2026-10-22 00:00 UTC; the six weekly bars start Monday 2026-11-09.
const NOW = new Date('2026-12-20T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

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
    return this.runsOf(q.agentId).filter((r) => r.ranAt >= q.since);
  }
  async listFindings(_ws: string, q: StatsRunQuery) {
    return (this.data.findings ?? []).filter((f) => f.at >= q.since && (q.agentId === undefined || f.agentId === q.agentId));
  }
  async recentRuns(_ws: string, agentId: string, limit: number) {
    return this.runsOf(agentId).slice(0, limit);
  }
  async lastRunByAgent() {
    const out = new Map<string, Date>();
    for (const r of this.runsOf()) if (r.agentId && !out.has(r.agentId)) out.set(r.agentId, r.ranAt);
    return [...out].map(([agentId, ranAt]) => ({ agentId, ranAt }));
  }
  async skillUsage() {
    return this.data.skills ?? [];
  }
  async memoryUsage() {
    return this.data.memory ?? [];
  }
}

const service = (data: FakeData) => new AgentStatsService({ store: new FakeStatsStore(data) });

beforeEach(() => {
  vi.useFakeTimers();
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
    const stats = await service({ findings }).stats('ws', 'a1', 30);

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
    const stats = await service({ findings }).stats('ws', 'a1', 30);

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

  it('has accept_rate null (not 0) when nothing was triaged', async () => {
    const stats = await service({ findings: [finding(), finding({ source: 'ci' })] }).stats('ws', 'a1', 30);
    // no studio-triaged finding => "—", not 0%
    expect(stats.accept_rate).toBeNull();
    expect(stats.dismiss_rate).toBeNull();
  });

  it('reports the previous period average cost and accept rate for the deltas (CI-AC27)', async () => {
    const runs = [
      run({ costUsd: 0.2, ranAt: daysAgo(2) }),
      run({ costUsd: 0.4, ranAt: daysAgo(3), source: 'ci' }),
      run({ costUsd: null, ranAt: daysAgo(4) }),
      // previous 30-day period: 2026-10-22 .. 2026-11-20
      run({ costUsd: 1, ranAt: daysAgo(35) }),
      run({ costUsd: 3, ranAt: daysAgo(50), source: 'ci' }),
      // older than both periods: ignored
      run({ costUsd: 100, ranAt: daysAgo(70) }),
    ];
    const findings = [
      finding({ at: daysAgo(2), acceptedAt: daysAgo(2) }),
      // previous period findings, triaged then
      finding({ at: daysAgo(40), acceptedAt: daysAgo(40) }),
      finding({ at: daysAgo(40), dismissedAt: daysAgo(40) }),
      finding({ at: daysAgo(41), dismissedAt: daysAgo(41) }),
      finding({ at: daysAgo(41), dismissedAt: daysAgo(41) }),
    ];
    const stats = await service({ runs, findings }).stats('ws', 'a1', 30);

    // current: known costs 0.2 and 0.4 average 0.3 (the unknown one is not $0); previous: (1 + 3) / 2
    expect(stats.avg_cost_usd).toBeCloseTo(0.3, 10);
    expect(stats.avg_cost_prev_usd).toBeCloseTo(2, 10);
    // current accept rate 1/1; previous 1 accepted of 4 triaged
    expect(stats.accept_rate).toBe(1);
    expect(stats.accept_rate_prev).toBe(0.25);
    // runs count local and CI together, split by source
    expect(stats).toMatchObject({ runs: 3, runs_local: 2, runs_ci: 1, window_days: 30 });
  });

  it('fills the six weekly severity bars, oldest first (CI-AC28)', async () => {
    const findings = [
      finding({ severity: 'CRITICAL', at: daysAgo(0) }), // w6 (week of Mon 12-14)
      finding({ severity: 'WARNING', at: new Date('2026-12-14T00:00:00Z') }), // w6, first instant of the week
      finding({ severity: 'WARNING', at: new Date('2026-12-13T23:59:59Z'), source: 'ci' }), // w5, Sunday before
      finding({ severity: 'SUGGESTION', at: new Date('2026-11-09T08:00:00Z') }), // w1
      finding({ severity: 'CRITICAL', at: new Date('2026-11-08T08:00:00Z') }), // before w1: not drawn
    ];
    const stats = await service({ findings }).stats('ws', 'a1', 30);

    // weeks are UTC Monday-start buckets w1..w6
    expect(stats.findings_by_week).toEqual([
      { label: 'w1', CRITICAL: 0, WARNING: 0, SUGGESTION: 1 },
      { label: 'w2', CRITICAL: 0, WARNING: 0, SUGGESTION: 0 },
      { label: 'w3', CRITICAL: 0, WARNING: 0, SUGGESTION: 0 },
      { label: 'w4', CRITICAL: 0, WARNING: 0, SUGGESTION: 0 },
      { label: 'w5', CRITICAL: 0, WARNING: 1, SUGGESTION: 0 },
      { label: 'w6', CRITICAL: 1, WARNING: 1, SUGGESTION: 0 },
    ]);
  });

  it('lists top skills and memory as shares of runs, with the memory text (CI-AC28)', async () => {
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
    }).stats('ws', 'a1', 30);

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

  it('returns the 20 newest runs as history with source and the CI PR number (CI-AC29, Q24)', async () => {
    const runs = [
      ...Array.from({ length: 22 }, (_, i) => run({ ranAt: daysAgo(2 + i), costUsd: 0.1, tokensIn: 10, tokensOut: 5 })),
      run({ runId: 'ci-1', source: 'ci', repo: 'acme/ci', prNumber: 77, ranAt: daysAgo(1), findingsCount: 3 }),
      run({ runId: 'old', ranAt: daysAgo(200) }),
    ];
    const stats = await service({ runs }).stats('ws', 'a1', 30);

    // 20 rows, newest first, the CI run on top with its repository and PR number
    expect(stats.run_history).toHaveLength(20);
    expect(stats.run_history[0]).toMatchObject({
      run_id: 'ci-1',
      source: 'ci',
      repo: 'acme/ci',
      pr_number: 77,
      findings_count: 3,
      tokens: null,
    });
    expect(stats.run_history[1]).toMatchObject({ source: 'local', pr_number: 1, tokens: 15, cost_usd: 0.1 });
    // the last run time is the newest run's
    expect(stats.last_run_at).toBe(daysAgo(1).toISOString());
  });

  it('counts tasks over local and CI runs and fills runs by day over the window (CI-AC27, CI-AC33)', async () => {
    const runs = [
      run({ repo: 'acme/w', prNumber: 1, ranAt: daysAgo(0) }),
      run({ repo: 'acme/w', prNumber: 1, source: 'ci', ranAt: daysAgo(0) }), // same task reviewed in CI
      run({ repo: 'acme/w', prNumber: 2, source: 'ci', ranAt: daysAgo(3) }),
      run({ repo: null, prNumber: null, ranAt: daysAgo(3) }), // unknown task
    ];
    const stats = await service({ runs }).stats('ws', 'a1', 30);

    // acme/w#1 and acme/w#2
    expect(stats.task_count).toBe(2);
    // 30 UTC days ending today, two runs today and two three days ago
    expect(stats.runs_by_day).toHaveLength(30);
    expect(stats.runs_by_day.at(-1)).toEqual({ label: '2026-12-20', value: 2 });
    expect(stats.runs_by_day.at(-4)).toEqual({ label: '2026-12-17', value: 2 });
  });

  it('produces a response that satisfies the AgentStats contract', async () => {
    const stats = await service({
      runs: [run({ costUsd: 0.5, durationMs: 1000, tokensIn: 10, tokensOut: 5 }), run({ source: 'ci', prNumber: 9 })],
      findings: [finding({ acceptedAt: daysAgo(1) }), finding({ source: 'ci' })],
      skills: [{ label: 'sql', runs: 2 }],
      memory: [{ label: 'note', runs: 1 }],
    }).stats('ws', 'a1', 30);

    const parsed = AgentStats.safeParse(stats);
    // every field matches the shared contract
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  });

  it('refuses an unknown agent with a 404 error', async () => {
    // the agent is not in the workspace
    await expect(service({}).stats('ws', 'missing', 30)).rejects.toBeInstanceOf(NotFoundError);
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
    }).performance('ws', 30);

    // A reviewed {1, 2} (2 in CI), B reviewed {2}: one shared task, not comparable; the idle agent is not compared
    expect(perf).toMatchObject({ comparable: false, shared_task_count: 1 });
    const byId = Object.fromEntries(perf.agents.map((a) => [a.agent_id, a]));
    // each row carries its own task count for the caveat
    expect(byId.a).toMatchObject({ task_count: 2, runs: 2, runs_local: 1, runs_ci: 1 });
    expect(byId.b).toMatchObject({ task_count: 1 });
    expect(byId.idle).toMatchObject({ task_count: 0, runs: 0 });
  });

  it('is comparable when a CI review and a local review cover the same tasks (CI-AC33)', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', repo: 'acme/w', prNumber: 5, source: 'ci' }),
        run({ agentId: 'b', repo: 'acme/w', prNumber: 5 }),
      ],
    }).performance('ws', 30);

    // same (repository, PR) task set => no caveat; the idle agent does not break it
    expect(perf).toMatchObject({ comparable: true, shared_task_count: 1 });
  });

  it('gives each agent its own accept rate and pools the overall rate over studio-triaged findings (CI-AC26, Q5)', async () => {
    const perf = await service({
      agents,
      findings: [
        ...Array.from({ length: 3 }, () => finding({ agentId: 'a', acceptedAt: daysAgo(1) })),
        finding({ agentId: 'a', dismissedAt: daysAgo(1) }),
        finding({ agentId: 'a', source: 'ci' }),
        finding({ agentId: 'b' }),
        finding({ agentId: 'b', at: daysAgo(40), dismissedAt: daysAgo(40) }), // previous period
      ],
    }).performance('ws', 30);
    const byId = Object.fromEntries(perf.agents.map((a) => [a.agent_id, a]));

    // A: 3 of 4 studio-triaged; its CI finding is untriaged
    expect(byId.a).toMatchObject({ accept_rate: 0.75, accepted: 3, dismissed: 1, pending: 1 });
    // B triaged nothing in the period, so its rate is "—"; its previous rate is 0 of 1
    expect(byId.b!.accept_rate).toBeNull();
    expect(byId.b!.accept_rate_prev).toBe(0);
    // pooled: 3 accepted of 4 triaged
    expect(perf.accept_rate_avg).toBe(0.75);
    // rows are sorted by accept rate, highest first, unknown rates last
    expect(perf.agents[0]!.agent_id).toBe('a');
  });

  it('shows a deleted agent as its own cost slice and counts unknown-cost runs, never as $0 (CI-AC32)', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', model: 'm-1', costUsd: 1.5 }),
        run({ agentId: null, model: 'm-1', costUsd: 0.25, source: 'ci' }), // agent deleted
        run({ agentId: 'gone', model: 'm-2', costUsd: 0.25 }), // id of an agent no longer listed
        run({ agentId: 'b', model: null, costUsd: 0.5 }),
        run({ agentId: 'b', costUsd: null }),
        run({ agentId: null, costUsd: null }),
      ],
    }).performance('ws', 30);

    // one "Deleted agent" slice holds every run without a live agent
    expect(perf.cost_by_agent).toEqual([
      { label: 'A', usd: 1.5 },
      { label: 'B', usd: 0.5 },
      { label: 'Deleted agent', usd: 0.5 },
    ]);
    // by model over known costs only; a run without a model has its own slice
    expect(perf.cost_by_model).toEqual([
      { label: 'm-1', usd: 1.75 },
      { label: 'Unknown model', usd: 0.5 },
      { label: 'm-2', usd: 0.25 },
    ]);
    // unknown costs are counted, and the deleted agent's runs count in the totals
    expect(perf).toMatchObject({ cost_unknown_runs: 2, runs_total: 6 });
    expect(perf.cost_total_usd).toBeCloseTo(2.5, 10);
  });

  it('compares total cost and per-agent rows with the previous period of the same length (CI-AC30, Q14)', async () => {
    const perf = await service({
      agents,
      runs: [
        run({ agentId: 'a', costUsd: 1, ranAt: daysAgo(2), durationMs: 1000 }),
        run({ agentId: 'a', costUsd: 3, ranAt: daysAgo(6), durationMs: 3000 }),
        run({ agentId: 'a', costUsd: 5, ranAt: daysAgo(8) }), // previous 7-day period
        run({ agentId: 'b', costUsd: 2, ranAt: daysAgo(13) }), // previous 7-day period
        run({ agentId: 'b', costUsd: 9, ranAt: daysAgo(20) }), // older than both
      ],
    }).performance('ws', 7);
    const a = perf.agents.find((x) => x.agent_id === 'a')!;

    // 7-day period: A's two runs; previous 7 days: 5 + 2
    expect(perf).toMatchObject({ window_days: 7, runs_total: 2 });
    expect(perf.cost_total_usd).toBe(4);
    expect(perf.cost_total_prev_usd).toBe(7);
    expect(perf.runs_by_day).toHaveLength(7);
    // the row: average cost and duration, previous average cost, last run, newest runs first
    expect(a).toMatchObject({ avg_cost_usd: 2, avg_duration_ms: 2000, cost_usd_prev: 5 });
    expect(a.last_run_at).toBe(daysAgo(2).toISOString());
    expect(a.recent.map((r) => r.cost_usd)).toEqual([1, 3]);
    // the most active agent is A
    expect(perf.most_active_agent).toMatchObject({ agent_id: 'a', runs: 2 });
  });

  it('has no most-active agent and null totals when nothing ran, and validates against the contract', async () => {
    const perf = await service({ agents }).performance('ws', 30);

    // no runs: no most-active agent, unknown (not $0) totals, trivially comparable
    expect(perf).toMatchObject({ most_active_agent: null, cost_total_usd: null, cost_total_prev_usd: null, comparable: true });
    const parsed = AgentPerformance.safeParse(perf);
    // the response matches the shared contract
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  });
});
