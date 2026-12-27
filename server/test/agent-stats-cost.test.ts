// Covers (pure cost rules, APD-AC9, AC10, AC21, AC22):
// - CostSummary for all-billed, mixed, all-estimated and source-not-recorded runs with exact invariants
// - runs without a known cost are counted, never $0
// - by-agent slices keyed by agent id (same-name agents stay apart), one Deleted agent slice, Unknown model
import { describe, it, expect } from 'vitest';
import { CostSummary } from '@devdigest/shared';
import { costByAgent, costByModel, costSummary, runCostSource } from '../src/modules/agent-stats/domain/cost.js';
import type { StatsRun } from '../src/modules/agent-stats/domain.js';

type R = Pick<StatsRun, 'agentId' | 'model' | 'costUsd' | 'costSource'>;
const r = (over: Partial<R> = {}): R => ({ agentId: 'a', model: 'm-1', costUsd: null, costSource: null, ...over });

function expectInvariants(runs: R[]) {
  const s = costSummary(runs);
  // the summary matches the shared contract and its counts partition the runs
  expect(CostSummary.safeParse(s).success).toBe(true);
  expect(s.runs_with_cost + s.runs_without_cost).toBe(runs.length);
  expect(s.runs_billed + s.runs_estimated).toBe(s.runs_with_cost);
  expect(s.runs_source_unrecorded).toBeLessThanOrEqual(s.runs_estimated);
  // total is exactly billed + estimated (null only when no cost is known)
  if (s.total_usd !== null) expect(s.total_usd).toBe(s.billed_usd + s.estimated_usd);
  return s;
}

describe('runCostSource', () => {
  it('is the stored source, "unrecorded" for a known cost without one, and null for an unknown cost', () => {
    expect(runCostSource({ costUsd: 1, costSource: 'provider' })).toBe('provider');
    expect(runCostSource({ costUsd: 1, costSource: 'estimate' })).toBe('estimate');
    // a cost stored before sources were recorded
    expect(runCostSource({ costUsd: 1, costSource: null })).toBe('unrecorded');
    // no cost: the source is irrelevant
    expect(runCostSource({ costUsd: null, costSource: 'provider' })).toBeNull();
  });
});

describe('costSummary (APD-AC21, APD-AC22)', () => {
  it('CostSummary all-billed, mixed, all-estimated and source-not-recorded with exact invariants', () => {
    const billed = expectInvariants([r({ costUsd: 0.25, costSource: 'provider' }), r({ costUsd: 0.75, costSource: 'provider' })]);
    // every cost reported by the provider
    expect(billed).toMatchObject({ basis: 'billed', total_usd: 1, avg_usd: 0.5, billed_usd: 1, estimated_usd: 0, runs_billed: 2 });

    const mixed = expectInvariants([
      r({ costUsd: 0.5, costSource: 'provider' }),
      r({ costUsd: 0.25, costSource: 'estimate' }),
      r({ costUsd: 0.25, costSource: null }),
    ]);
    // billed 0.5, estimated 0.25 + 0.25 (the unrecorded run counts as estimated)
    expect(mixed).toMatchObject({
      basis: 'mixed',
      total_usd: 1,
      billed_usd: 0.5,
      estimated_usd: 0.5,
      runs_billed: 1,
      runs_estimated: 2,
      runs_source_unrecorded: 1,
    });

    const estimated = expectInvariants([r({ costUsd: 0.2, costSource: 'estimate' })]);
    expect(estimated).toMatchObject({ basis: 'estimated', billed_usd: 0, estimated_usd: 0.2, runs_source_unrecorded: 0 });

    const unrecorded = expectInvariants([r({ costUsd: 0.2 }), r({ costUsd: 0.4 })]);
    // runs stored before sources were recorded: estimated, "source not recorded" on both
    expect(unrecorded).toMatchObject({ basis: 'estimated', runs_estimated: 2, runs_source_unrecorded: 2 });
    expect(unrecorded.avg_usd).toBeCloseTo(0.3, 10);
  });

  it('runs without cost are counted, never $0', () => {
    const s = expectInvariants([r({ costUsd: 0.5, costSource: 'provider' }), r(), r({ costSource: 'provider' })]);
    // two runs have no cost: they are left out of total and average, and counted
    expect(s).toMatchObject({ total_usd: 0.5, avg_usd: 0.5, runs_with_cost: 1, runs_without_cost: 2 });

    const none = expectInvariants([r(), r()]);
    // nothing known: total and average are null ("—"), not 0
    expect(none).toMatchObject({ basis: 'none', total_usd: null, avg_usd: null, runs_without_cost: 2, billed_usd: 0 });
    expect(expectInvariants([])).toMatchObject({ basis: 'none', total_usd: null, runs_without_cost: 0 });

    // a provider-reported $0 is a known cost
    expect(expectInvariants([r({ costUsd: 0, costSource: 'provider' })])).toMatchObject({ total_usd: 0, basis: 'billed' });
  });
});

describe('breakdowns (APD-AC9, APD-AC10)', () => {
  it('by-agent slices keyed by agent id keep same-name agents apart; one Deleted agent slice; Unknown model', () => {
    const agents = [
      { id: 'a1', name: 'Security' },
      { id: 'a2', name: 'Security' }, // same name, another agent
      { id: 'a3', name: 'Perf' },
    ];
    const runs: R[] = [
      r({ agentId: 'a1', model: 'm-1', costUsd: 1, costSource: 'provider' }),
      r({ agentId: 'a2', model: 'm-1', costUsd: 0.5, costSource: 'estimate' }),
      r({ agentId: 'a2', model: null, costUsd: 0.25, costSource: null }),
      r({ agentId: null, model: 'm-2', costUsd: 0.125, costSource: 'provider' }), // agent deleted
      r({ agentId: 'gone', model: 'm-2', costUsd: 0.125, costSource: 'estimate' }), // id no longer listed
      r({ agentId: 'a3', model: 'm-1', costUsd: null }), // unknown cost: no slice for a3
    ];

    const byAgent = costByAgent(runs, agents);
    // two Security slices by id, one Deleted agent slice (agent_id null), largest first, split by source
    expect(byAgent).toEqual([
      { agent_id: 'a1', label: 'Security', usd: 1, billed_usd: 1, estimated_usd: 0 },
      { agent_id: 'a2', label: 'Security', usd: 0.75, billed_usd: 0, estimated_usd: 0.75 },
      { agent_id: null, label: 'Deleted agent', usd: 0.25, billed_usd: 0.125, estimated_usd: 0.125 },
    ]);

    const byModel = costByModel(runs);
    // equal amounts sort by label
    expect(byModel).toEqual([
      { label: 'm-1', usd: 1.5, billed_usd: 1, estimated_usd: 0.5 },
      { label: 'm-2', usd: 0.25, billed_usd: 0.125, estimated_usd: 0.125 },
      { label: 'Unknown model', usd: 0.25, billed_usd: 0, estimated_usd: 0.25 },
    ]);

    // both breakdowns add up to TOTAL COST over the same runs
    const total = costSummary(runs).total_usd as number;
    expect(byAgent.reduce((a, s) => a + s.usd, 0)).toBeCloseTo(total, 12);
    expect(byModel.reduce((a, s) => a + s.usd, 0)).toBeCloseTo(total, 12);
  });
});
