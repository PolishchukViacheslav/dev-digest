// Covers:
// - accept rate = accepted / (accepted + dismissed); null when nothing is triaged (CI-AC26)
// - comparable is false with per-agent task counts and the shared count; one agent has no caveat (CI-AC33)
// - cost / latency averages ignore unknown values and never count them as 0 (CI-AC32)
// - top-by-share: shares sum to the total, sorted descending, limited to n
// - small sample under 5 decided findings (APD-AC12); most-active agent (APD-AC8); pooled totals (E8)
// - triage counts only studio findings (Q5); tasks include CI runs (CI-AC33)
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  acceptRate,
  previousAcceptRate,
  checkComparability,
  costDelta,
  averageCost,
  averageLatency,
  topByShare,
  triageCounts,
  taskSet,
  sumKnown,
  topByRunShare,
  utcWeekStart,
} from '../src/modules/agent-stats/domain.js';
import { agentFigures, isSmallSample, mostActiveAgent, pooledTotals } from '../src/modules/agent-stats/domain/figures.js';
import type { StatsFinding, StatsRun } from '../src/modules/agent-stats/domain.js';

// Fixed clock: Sunday 2026-12-20 12:00 UTC
const NOW = new Date('2026-12-20T12:00:00.000Z');

describe('agent-stats domain', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('acceptRate (CI-AC26)', () => {
    it('is accepted / (accepted + dismissed)', () => {
      // 39 accepted, 11 dismissed => 78%; untriaged findings are not in the formula
      expect(acceptRate(39, 11)).toBeCloseTo(0.78, 10);
      expect(acceptRate(1, 1)).toBe(0.5);
      expect(acceptRate(5, 0)).toBe(1);
      expect(acceptRate(0, 4)).toBe(0);
    });

    it('is null, not 0, when the denominator is 0', () => {
      // "no triaged findings" must be distinguishable from "everything dismissed"
      expect(acceptRate(0, 0)).toBeNull();
      expect(acceptRate(0, 4)).not.toBeNull();
      expect(previousAcceptRate(0, 0)).toBeNull();
      expect(previousAcceptRate(3, 1)).toBe(0.75);
    });
  });

  describe('checkComparability (CI-AC33)', () => {
    const set = (agentId: string, ...tasks: string[]) => ({ agentId, tasks: new Set(tasks) });

    it('is not comparable when agents reviewed different tasks, reporting each count and the shared count', () => {
      const result = checkComparability([set('a', 'r:1', 'r:2', 'r:3'), set('b', 'r:2', 'r:3', 'r:4', 'r:5')]);
      expect(result).toEqual({
        comparable: false,
        sharedCount: 2,
        perAgentCounts: [
          { agentId: 'a', count: 3 },
          { agentId: 'b', count: 4 },
        ],
      });
    });

    it('is comparable when every agent reviewed exactly the same tasks', () => {
      const result = checkComparability([set('a', 'r:1', 'r:2'), set('b', 'r:2', 'r:1')]);
      expect(result).toMatchObject({ comparable: true, sharedCount: 2 });
    });

    it('does not compare a single agent, or none, with itself', () => {
      // one agent => no caveat
      expect(checkComparability([set('a', 'r:1')])).toMatchObject({ comparable: true, sharedCount: 1 });
      expect(checkComparability([])).toEqual({ comparable: true, sharedCount: 0, perAgentCounts: [] });
    });

    it('is not comparable when agents share no task at all', () => {
      expect(checkComparability([set('a', 'r:1'), set('b', 'r:2')])).toMatchObject({ comparable: false, sharedCount: 0 });
    });

    it('is not comparable when one agent reviewed a subset of the other', () => {
      // a's tasks are all shared, but b did more => still different task sets
      expect(checkComparability([set('a', 'r:1'), set('b', 'r:1', 'r:2')])).toMatchObject({ comparable: false, sharedCount: 1 });
    });
  });

  describe('triageCounts (CI-AC26, Q5)', () => {
    const f = (source: 'studio' | 'ci', accepted: boolean, dismissed: boolean) => ({
      source,
      acceptedAt: accepted ? NOW : null,
      dismissedAt: dismissed ? NOW : null,
    });

    it('counts only studio findings as triaged; CI findings are untriaged', () => {
      // studio: accepted, dismissed, both (= accepted), untouched; CI: one marked accepted cannot count
      expect(triageCounts([f('studio', true, false), f('studio', false, true), f('studio', true, true), f('studio', false, false), f('ci', true, false), f('ci', false, false)])).toEqual({
        accepted: 2,
        dismissed: 1,
        untriaged: 3,
      });
    });
  });

  describe('taskSet (CI-AC33, Q22)', () => {
    it('keys tasks by repository and PR number across local and CI runs, skipping unknown ones', () => {
      const tasks = taskSet([
        { repo: 'acme/w', prNumber: 1 },
        { repo: 'acme/w', prNumber: 1 },
        { repo: 'acme/x', prNumber: 1 },
        { repo: null, prNumber: 2 },
        { repo: 'acme/w', prNumber: null },
      ]);
      // two distinct (repository, PR) pairs; runs with an unknown part are not tasks
      expect([...tasks].sort()).toEqual(['acme/w#1', 'acme/x#1']);
    });
  });

  describe('sums (CI-AC32)', () => {
    it('sumKnown is null when no cost is known, never 0', () => {
      // unknown is not $0
      expect(sumKnown([null, null])).toBeNull();
      // a known zero is a real total
      expect(sumKnown([0, null])).toBe(0);
      expect(sumKnown([0.5, null, 1])).toBe(1.5);
    });
  });

  describe('topByRunShare (CI-AC28)', () => {
    it('divides by the number of runs, keeps the top n and drops unused items', () => {
      const top = topByRunShare(
        [
          { label: 'b', runs: 1 },
          { label: 'a', runs: 4 },
          { label: 'c', runs: 2 },
          { label: 'z', runs: 0 },
        ],
        4,
        2,
      );
      // a skill used by every run has share 1, even if other skills were also used
      expect(top).toEqual([
        { label: 'a', share: 1 },
        { label: 'c', share: 0.5 },
      ]);
      // no runs, no shares
      expect(topByRunShare([{ label: 'a', runs: 1 }], 0, 5)).toEqual([]);
    });
  });

  describe('cost and latency', () => {
    it('averageCost ignores unknown costs instead of counting them as $0 (CI-AC32)', () => {
      expect(averageCost([0.1, null, 0.3])).toBeCloseTo(0.2, 10);
      expect(averageCost([null, null])).toBeNull();
      expect(averageCost([])).toBeNull();
      // a known zero cost is a real value
      expect(averageCost([0, 0.2])).toBeCloseTo(0.1, 10);
    });

    it('averageLatency ignores nulls and rounds to whole ms', () => {
      expect(averageLatency([100, null, 201])).toBe(151);
      expect(averageLatency([null])).toBeNull();
    });

    it('costDelta is current minus previous and null when either is unknown', () => {
      expect(costDelta(0.5, 0.8)).toBeCloseTo(-0.3, 10);
      expect(costDelta(0.5, null)).toBeNull();
      expect(costDelta(null, 0.5)).toBeNull();
    });
  });

  describe('topByShare', () => {
    it('sorts by share descending, keeps the top n and shares are fractions of the total', () => {
      const out = topByShare(
        [
          { name: 'a', count: 1 },
          { name: 'b', count: 6 },
          { name: 'c', count: 3 },
        ],
        2,
      );
      expect(out.map((i) => i.name)).toEqual(['b', 'c']);
      expect(out[0]!.share).toBeCloseTo(0.6, 10);
      expect(out[1]!.share).toBeCloseTo(0.3, 10);
    });

    it('returns nothing when there is nothing to share', () => {
      expect(topByShare([], 5)).toEqual([]);
      expect(topByShare([{ name: 'a', count: 0 }], 5)).toEqual([]);
    });
  });

  describe('small sample (APD-AC12)', () => {
    it('small_sample is false at 5 decided and true at 4', () => {
      const studio = (n: number): StatsFinding[] =>
        Array.from({ length: n }, () => ({
          agentId: 'a',
          source: 'studio' as const,
          severity: 'WARNING',
          category: 'bug',
          at: NOW,
          acceptedAt: NOW,
          dismissedAt: null,
        }));
      // exactly 5 decided findings is not a small sample, 4 is
      expect(isSmallSample(5)).toBe(false);
      expect(isSmallSample(4)).toBe(true);
      expect(agentFigures({ runs: [], prevRuns: [], findings: studio(5), prevFindings: [] }).smallSample).toBe(false);
      expect(agentFigures({ runs: [], prevRuns: [], findings: studio(4), prevFindings: [] }).smallSample).toBe(true);
      // nothing decided is also a small sample, and its rate stays null
      expect(agentFigures({ runs: [], prevRuns: [], findings: [], prevFindings: [] })).toMatchObject({
        smallSample: true,
        acceptRate: null,
        decided: 0,
      });
    });
  });

  describe('mostActiveAgent (APD-AC8)', () => {
    const row = (agentId: string, name: string, runs: number) => ({ agentId, name, runs });

    it('most-active agent: most runs, ties A–Z, a deleted agent with more runs is never named, none without runs', () => {
      // rows only hold existing agents, so a deleted agent's runs can never win however many it has
      expect(mostActiveAgent([row('a', 'Beta', 3), row('b', 'Alpha', 5), row('c', 'Zed', 4)])?.agentId).toBe('b');
      // a tie on runs goes to the name that sorts first
      expect(mostActiveAgent([row('a', 'Beta', 5), row('b', 'Alpha', 5)])?.agentId).toBe('b');
      // agents without runs are never named; no agent with runs means none
      expect(mostActiveAgent([row('a', 'Beta', 0), row('b', 'Alpha', 0)])).toBeNull();
      expect(mostActiveAgent([])).toBeNull();
    });
  });

  describe('agentFigures and pooledTotals (APD-AC18, E8)', () => {
    const at = new Date('2026-12-19T10:00:00Z');
    const mk = (over: Partial<StatsRun>): StatsRun => ({
      runId: 'r',
      agentId: 'a',
      source: 'local',
      status: 'done',
      repo: 'o/r',
      prNumber: 1,
      model: 'm',
      costUsd: null,
      costSource: null,
      durationMs: null,
      tokensIn: null,
      tokensOut: null,
      findingsCount: null,
      ranAt: at,
      ...over,
    });

    it('builds the split, averages, last run and tasks from one pass over the runs', () => {
      const f = agentFigures({
        runs: [
          mk({ costUsd: 0.2, costSource: 'provider', durationMs: 1000, ranAt: new Date('2026-12-18T00:00:00Z') }),
          mk({ source: 'ci', costUsd: 0.4, durationMs: 2000, prNumber: 2 }),
          mk({ costUsd: null, prNumber: null }),
        ],
        prevRuns: [mk({ costUsd: 1 })],
        findings: [],
        prevFindings: [],
      });
      // 2 local + 1 CI; unknown cost and no duration are skipped, never counted as 0
      expect(f).toMatchObject({ runs: 3, runsLocal: 2, runsCi: 1, avgDurationMs: 1500, avgCostPrevUsd: 1 });
      expect(f.avgCostUsd).toBeCloseTo(0.3, 10);
      expect(f.cost.runs_without_cost).toBe(1);
      expect(f.lastRunAt).toEqual(at);
      expect([...f.tasks].sort()).toEqual(['o/r#1', 'o/r#2']);
    });

    it('pools totals over studio findings only, deleted agents included', () => {
      const f = (over: Partial<StatsFinding>): StatsFinding => ({
        agentId: 'a',
        source: 'studio',
        severity: 'WARNING',
        category: 'bug',
        at,
        acceptedAt: null,
        dismissedAt: null,
        ...over,
      });
      const totals = pooledTotals([
        f({ acceptedAt: at }),
        f({ agentId: null, dismissedAt: at }), // deleted agent's finding still counts
        f({}),
        f({ source: 'ci', acceptedAt: null }),
      ]);
      // CI finding is not a studio finding: accepted 1, dismissed 1, undecided 1, rate 1/2, small sample
      expect(totals).toEqual({ accepted: 1, dismissed: 1, undecided: 1, decided: 2, accept_rate: 0.5, small_sample: true });
    });
  });

  describe('utcWeekStart', () => {
    it('is the UTC Monday 00:00 of the week', () => {
      // Sunday 2026-12-20 belongs to the week of Monday 2026-12-14
      expect(utcWeekStart(NOW).toISOString()).toBe('2026-12-14T00:00:00.000Z');
    });
  });
});
