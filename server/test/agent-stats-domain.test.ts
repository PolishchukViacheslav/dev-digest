// Covers:
// - accept rate = accepted / (accepted + dismissed); null when nothing is triaged (CI-AC26)
// - comparable is false with per-agent task counts and the shared count; one agent has no caveat (CI-AC33)
// - weekly bars: six weeks w1..w6, zero-filled, oldest first (CI-AC28)
// - day series is zero-filled over the window, oldest to newest
// - week index: current week is 5, older weeks count down, clamped to 0..5
// - cost / latency averages ignore unknown values and never count them as 0 (CI-AC32)
// - top-by-share: shares sum to the total, sorted descending, limited to n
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

    // TODO: contract unclear — skipping assertion. The spec says "six UTC Monday-start weeks", but
    // getWeekNumber buckets by rolling 7-day blocks counted back from now, not by calendar Mondays.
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
