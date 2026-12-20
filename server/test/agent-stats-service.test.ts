// Covers:
// - stats(): accepted / dismissed / pending counts and accept_rate with null at denominator 0 (CI-AC26)
// - a finding both accepted and dismissed counts once, as accepted
// - findings_by_category carries integer counts, not money (CI-AC28)
// - the response validates against the AgentStats contract
// - performance(): comparable=false with shared_task_count, "Deleted agent" slice, unknown-cost runs (CI-AC32, CI-AC33)
// - performance(): rows carry accept rate with null at denominator 0, overall average over all triaged findings
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AgentStats, AgentPerformance } from '@devdigest/shared';
import { AgentStatsService } from '../src/modules/agent-stats/service.js';
import type { StatsStore, StatsFinding } from '../src/modules/agent-stats/ports.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const T = new Date('2026-12-19T09:00:00.000Z');

const finding = (over: Partial<StatsFinding> = {}): StatsFinding => ({
  agentId: 'a1',
  severity: 'WARNING',
  category: 'bug',
  acceptedAt: null,
  dismissedAt: null,
  ...over,
});

function storeWith(over: Partial<Awaited<ReturnType<StatsStore['getAgentStats']>>>): StatsStore {
  return {
    getAgentStats: async () => ({
      agentId: 'a1',
      agentName: 'Security',
      agentEnabled: true,
      runs: [],
      findings: [],
      skills: [],
      memory: [],
      runHistory: [],
      ...over,
    }),
    getAgentPerformance: async () => {
      throw new Error('not used');
    },
  };
}

describe('AgentStatsService.stats', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts accepted, dismissed and untriaged findings and computes the accept rate (CI-AC26)', async () => {
    const findings = [
      ...Array.from({ length: 3 }, () => finding({ acceptedAt: T })),
      finding({ dismissedAt: T }),
      finding({ acceptedAt: T, dismissedAt: T }), // triaged both ways: counts once, as accepted
      finding(),
      finding(),
    ];
    const stats = await new AgentStatsService({ store: storeWith({ findings }) }).stats('ws', 'a1', 30);

    // accepted 4, dismissed 1, pending 2 => 4 / (4 + 1)
    expect(stats).toMatchObject({ accepted: 4, dismissed: 1, pending: 2, findings_total: 7 });
    expect(stats.accept_rate).toBeCloseTo(0.8, 10);
    expect(stats.accepted + stats.dismissed + stats.pending).toBe(stats.findings_total);
  });

  it('has accept_rate null (not 0) when nothing was triaged', async () => {
    const stats = await new AgentStatsService({ store: storeWith({ findings: [finding(), finding()] }) }).stats('ws', 'a1');
    expect(stats.accept_rate).toBeNull();
    expect(stats.pending).toBe(2);
  });

  it('reports findings by category as integer counts (CI-AC28)', async () => {
    const findings = [
      finding({ category: 'security' }),
      finding({ category: 'security' }),
      finding({ category: 'bug' }),
    ];
    const stats = await new AgentStatsService({ store: storeWith({ findings }) }).stats('ws', 'a1');
    // the donut legend shows counts, so each slice carries a whole number, never currency
    expect(stats.findings_by_category).toEqual(
      expect.arrayContaining([
        { category: 'security', count: 2 },
        { category: 'bug', count: 1 },
      ]),
    );
    for (const c of stats.findings_by_category) expect(Number.isInteger(c.count)).toBe(true);
  });

  it('produces a response that satisfies the AgentStats contract for an agent with runs', async () => {
    const run = {
      runId: 'r1',
      status: 'done',
      source: 'local' as const,
      repoLocal: 'acme/w',
      repoCi: null,
      prNumberLocal: 3,
      costUsd: 0.5,
      durationMs: 1000,
      tokensIn: 10,
      tokensOut: 5,
      findingsCount: 1,
      ranAt: T,
    };
    const store = storeWith({
      runs: [run, { ...run, runId: 'r2', source: 'ci' as const, costUsd: null, repoCi: 'acme/w', repoLocal: null, prNumberLocal: null }],
      runHistory: [{ ...run, status: 'done' }],
      findings: [finding({ acceptedAt: T })],
      skills: [{ name: 'sql', count: 2 }],
    });
    const stats = await new AgentStatsService({ store }).stats('ws', 'a1', 30);

    // contract shape: run split, average cost ignores the unknown cost, series have fixed lengths
    const parsed = AgentStats.safeParse(stats);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
    expect(stats).toMatchObject({ runs: 2, runs_local: 1, runs_ci: 1, avg_cost_usd: 0.5, window_days: 30 });
    expect(stats.runs_by_day).toHaveLength(30);
    expect(stats.findings_by_week.map((w) => w.label)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);
    // TODO: suspected bug — findings_by_week is always built from an empty list (service comment: "not easily
    // computed"), so the weekly severity bars (CI-AC28) never show data; not asserted.
    // TODO: suspected bug — top_memory maps `m.name`, but memory rows carry `text`, so every entry's text is undefined.
  });
});

describe('AgentStatsService.performance', () => {
  const perfStore = (rows: any[], extra: Record<string, unknown> = {}): StatsStore => ({
    getAgentStats: async () => {
      throw new Error('not used');
    },
    getAgentPerformance: async () => ({
      rows,
      prevRows: [],
      costByAgent: [],
      costByModel: [],
      costUnknownRuns: 0,
      runsByDay: [],
      ...extra,
    }),
  });
  const row = (agentId: string, tasks: string[], over: Record<string, unknown> = {}) => ({
    agentId,
    agentName: agentId.toUpperCase(),
    agentEnabled: true,
    runs: tasks.length,
    runsLocal: tasks.length,
    runsCi: 0,
    costUsd: null,
    durationMs: null,
    acceptedCount: 0,
    dismissedCount: 0,
    pendingCount: 0,
    tasks: new Set(tasks),
    criticalCount: 0,
    warningCount: 0,
    suggestionCount: 0,
    ...over,
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('flags non-comparable agents with the shared task count (CI-AC33)', async () => {
    const perf = await new AgentStatsService({
      store: perfStore([row('a', ['r:1', 'r:2']), row('b', ['r:2', 'r:3', 'r:4'])]),
    }).performance('ws', 30);
    expect(perf).toMatchObject({ comparable: false, shared_task_count: 1 });
    expect(AgentPerformance.safeParse(perf).success).toBe(true);
  });

  it('gives each agent an accept rate that is null without triaged findings, and an overall average over all of them (CI-AC26)', async () => {
    const perf = await new AgentStatsService({
      store: perfStore([
        row('a', ['r:1'], { acceptedCount: 3, dismissedCount: 1, pendingCount: 4 }),
        row('b', ['r:1'], { pendingCount: 2 }),
      ]),
    }).performance('ws', 30);
    const byId = Object.fromEntries(perf.agents.map((a) => [a.agent_id, a]));
    // 3 of 4 triaged accepted; b has nothing triaged
    expect(byId.a!.accept_rate).toBe(0.75);
    expect(byId.b!.accept_rate).toBeNull();
    expect(perf.accept_rate_avg).toBe(0.75);
  });

  it('shows a "Deleted agent" slice and counts unknown-cost runs separately, never as $0 (CI-AC32)', async () => {
    const perf = await new AgentStatsService({
      store: perfStore([row('a', ['r:1'])], {
        costByAgent: [
          { agentId: 'a', name: 'A', costUsd: 1.5 },
          { agentId: 'gone', name: '', costUsd: 0.5 },
        ],
        costByModel: [{ model: 'm-1', costUsd: 2 }],
        costUnknownRuns: 3,
      }),
    }).performance('ws', 30);
    expect(perf.cost_by_agent).toEqual([
      { label: 'A', usd: 1.5 },
      { label: 'Deleted agent', usd: 0.5 },
    ]);
    expect(perf.cost_by_model).toEqual([{ label: 'm-1', usd: 2 }]);
    expect(perf.cost_unknown_runs).toBe(3);
    expect(perf.cost_total_usd).toBeCloseTo(2, 10);
  });
});
