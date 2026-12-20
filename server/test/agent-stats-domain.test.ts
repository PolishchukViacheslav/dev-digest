// Covers:
// - accept rate = accepted / (accepted + dismissed); null when nothing is triaged (CI-AC26)
// - comparable is false with per-agent task counts and the shared count; one agent has no caveat (CI-AC33)
// - weekly bars: six weeks w1..w6, zero-filled, oldest first (CI-AC28)
// - day series is zero-filled over the window, oldest to newest
// - week index: current week is 5, older weeks count down, clamped to 0..5
// - cost / latency averages ignore unknown values and never count them as 0 (CI-AC32)
// - top-by-share: shares sum to the total, sorted descending, limited to n
// - weeks are UTC Monday-start calendar weeks (CI-AC28); periods are whole UTC days with a previous period (Q14)
// - triage counts only studio findings (Q5); tasks include CI runs (CI-AC33); deleted-agent cost slice (CI-AC32)
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  acceptRate,
  previousAcceptRate,
  checkComparability,
  daySeriesFilled,
  weekSeriesFilled,
  getWeekNumber,
  costDelta,
  averageCost,
  averageLatency,
  topByShare,
  statsWindow,
  triageCounts,
  taskSet,
  costByAgent,
  sumKnown,
  topByRunShare,
  findingsByWeek,
} from '../src/modules/agent-stats/domain.js';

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

  describe('weekSeriesFilled (CI-AC28)', () => {
    it('always returns six weeks w1..w6 with zeros for weeks without findings', () => {
      const bars = weekSeriesFilled([{ weekNumber: 5, CRITICAL: 2, WARNING: 1, SUGGESTION: 0 }]);
      expect(bars.map((b) => b.label)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);
      // only the current week (w6) has data; counts are integers
      expect(bars[5]).toEqual({ label: 'w6', CRITICAL: 2, WARNING: 1, SUGGESTION: 0 });
      for (const b of bars.slice(0, 5)) expect(b).toMatchObject({ CRITICAL: 0, WARNING: 0, SUGGESTION: 0 });
      for (const b of bars) for (const n of [b.CRITICAL, b.WARNING, b.SUGGESTION]) expect(Number.isInteger(n)).toBe(true);
    });

    it('returns six empty bars for no data', () => {
      expect(weekSeriesFilled([])).toHaveLength(6);
    });
  });

  describe('getWeekNumber', () => {
    it('maps now to week 5 and each earlier 7 days one week down, clamped to 0..5', () => {
      const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
      expect(getWeekNumber(daysAgo(0))).toBe(5);
      expect(getWeekNumber(daysAgo(6))).toBe(5);
      expect(getWeekNumber(daysAgo(7))).toBe(4);
      expect(getWeekNumber(daysAgo(35))).toBe(0);
      // older than the window clamps to the oldest bar; the future clamps to the newest
      expect(getWeekNumber(daysAgo(400))).toBe(0);
      expect(getWeekNumber(daysAgo(-3))).toBe(5);
    });

    it('buckets by UTC Monday-start calendar weeks, not rolling 7-day blocks (CI-AC28)', () => {
      // NOW is Sunday 2026-12-20: the current week began Monday 2026-12-14 00:00 UTC
      expect(getWeekNumber(new Date('2026-12-14T00:00:00Z'), NOW)).toBe(5);
      // one second earlier is the previous week, although it is under 7 days ago
      expect(getWeekNumber(new Date('2026-12-13T23:59:59Z'), NOW)).toBe(4);
      // the oldest bar starts on Monday 2026-11-09
      expect(getWeekNumber(new Date('2026-11-09T00:00:00Z'), NOW)).toBe(0);
    });
  });

  describe('statsWindow (Q14)', () => {
    it('spans whole UTC days ending today, with a previous period of the same length', () => {
      const w = statsWindow(NOW, 30);
      // 30 days ending 2026-12-20 start at 2026-11-21 00:00 UTC; the previous 30 start 2026-10-22
      expect(w.start.toISOString()).toBe('2026-11-21T00:00:00.000Z');
      expect(w.prevStart.toISOString()).toBe('2026-10-22T00:00:00.000Z');
      // six weekly bars start on Monday 2026-11-09; everything needed is loaded from the earlier bound
      expect(w.weeksStart.toISOString()).toBe('2026-11-09T00:00:00.000Z');
      expect(w.since).toEqual(w.prevStart);
    });

    it('loads from the weekly bars when the period is shorter than six weeks', () => {
      const w = statsWindow(NOW, 7);
      // 7 days: 2026-12-14 .. 12-20, previous 12-07 .. 12-13; the bars reach further back
      expect([w.start.toISOString(), w.prevStart.toISOString()]).toEqual([
        '2026-12-14T00:00:00.000Z',
        '2026-12-07T00:00:00.000Z',
      ]);
      expect(w.since).toEqual(w.weeksStart);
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

  describe('cost breakdowns (CI-AC32)', () => {
    it('merges runs without a live agent into one "Deleted agent" slice and skips unknown costs', () => {
      const names = new Map([['a', 'A']]);
      const slices = costByAgent(
        [
          { agentId: 'a', costUsd: 1 },
          { agentId: null, costUsd: 0.5 },
          { agentId: 'removed', costUsd: 0.25 },
          { agentId: 'a', costUsd: null },
        ],
        names,
        'Deleted agent',
      );
      // live agents by name, the rest in one slice, largest first
      expect(slices).toEqual([
        { label: 'A', usd: 1 },
        { label: 'Deleted agent', usd: 0.75 },
      ]);
    });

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

  describe('findingsByWeek (CI-AC28)', () => {
    it('leaves out findings before the first bar and in the future', () => {
      const bars = findingsByWeek(
        [
          { severity: 'CRITICAL', at: new Date('2026-11-08T23:59:59Z') },
          { severity: 'critical', at: new Date('2026-11-09T00:00:00Z') },
          { severity: 'WARNING', at: new Date('2026-12-21T00:00:00Z') },
        ],
        NOW,
      );
      // only the finding on the first instant of w1 is drawn; severity case does not matter
      expect(bars[0]).toEqual({ label: 'w1', CRITICAL: 1, WARNING: 0, SUGGESTION: 0 });
      expect(bars.slice(1).every((b) => b.CRITICAL + b.WARNING + b.SUGGESTION === 0)).toBe(true);
    });
  });

  describe('daySeriesFilled', () => {
    it('returns one point per day of the window, oldest to newest, ending today, zero-filled', () => {
      const series = daySeriesFilled([{ label: '2026-12-19', value: 3 }, { label: '2026-12-20', value: 1 }], 5);
      expect(series.map((p) => p.label)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
      expect(series.map((p) => p.value)).toEqual([0, 0, 0, 3, 1]);
    });

    it('ignores points outside the window', () => {
      const series = daySeriesFilled([{ label: '2020-01-01', value: 9 }], 3);
      expect(series.map((p) => p.value)).toEqual([0, 0, 0]);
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
});
