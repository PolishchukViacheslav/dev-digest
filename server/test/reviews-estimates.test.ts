// Covers:
// - estimates are the mean duration and mean cost of an agent's runs (MAR-AC9)
// - only the 10 newest completed runs count
// - runs with unknown cost are left out of the cost mean but kept in the time mean
// - an agent without history has null estimates and sample_runs 0
import { describe, it, expect } from 'vitest';
import { ESTIMATE_SAMPLE_RUNS, estimateForAgent, type DoneRunSample } from '../src/modules/reviews/domain/estimates.js';

const run = (duration_ms: number | null, cost_usd: number | null): DoneRunSample => ({ duration_ms, cost_usd });

describe('estimateForAgent', () => {
  it('means of the last 10 done runs, unknown costs left out', () => {
    // 10 newest: duration 1000 each, cost 0.02 each; the 11th and 12th are older outliers
    const newest = Array.from({ length: ESTIMATE_SAMPLE_RUNS }, () => run(1000, 0.02));
    const older = [run(900_000, 50), run(900_000, 50)];
    const est = estimateForAgent('a1', [...newest, ...older]);
    // contract: only the 10 newest runs are averaged
    expect(est).toMatchObject({ agent_id: 'a1', avg_duration_ms: 1000, sample_runs: 10 });
    expect(est.avg_cost_usd).toBeCloseTo(0.02, 10);

    const mixed = estimateForAgent('a2', [run(1000, 0.1), run(3000, null), run(2000, 0.3)]);
    // contract: unknown cost is ignored by the cost mean, but its duration still counts
    expect(mixed.avg_duration_ms).toBe(2000);
    expect(mixed.avg_cost_usd).toBeCloseTo(0.2, 10);
    expect(mixed.sample_runs).toBe(3);
  });

  it('has null estimates for an agent without history', () => {
    // contract: no runs → unknown, never 0
    expect(estimateForAgent('a3', [])).toEqual({
      agent_id: 'a3',
      avg_duration_ms: null,
      avg_cost_usd: null,
      sample_runs: 0,
    });
    // contract: all costs unknown → cost stays null, not 0
    expect(estimateForAgent('a4', [run(500, null)]).avg_cost_usd).toBeNull();
  });
});
