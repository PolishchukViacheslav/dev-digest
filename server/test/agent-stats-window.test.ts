// Covers (pure window rules, fixed `now`, no clock faking needed):
// - APD-AC5: no parameter = 30 days; presets are whole UTC days, start inclusive, end exclusive; a window that
//   includes today ends at the request time; the previous span has the same length right before the start (E2);
//   every other parameter set is 400 invalid_window naming the parameter
// - E4: series unit and bucket counts; E5: six equal severity parts with in_progress / upcoming
import { describe, it, expect } from 'vitest';
import { AppError } from '../src/platform/errors.js';
import { parseStatsWindow, toContractWindow, type RawWindowQuery } from '../src/modules/agent-stats/domain/window.js';
import { runsSeries, severityBuckets } from '../src/modules/agent-stats/domain/series.js';
import { StatsWindow } from '@devdigest/shared';

// Sunday 2026-12-20 12:00 UTC
const NOW = new Date('2026-12-20T12:00:00.000Z');
const DAY = 86_400_000;
const parse = (q: RawWindowQuery) => parseStatsWindow(q, NOW);
const iso = (d: Date) => d.toISOString();

function failure(q: RawWindowQuery): AppError {
  try {
    parse(q);
  } catch (e) {
    if (e instanceof AppError) return e;
    throw e;
  }
  throw new Error(`expected invalid_window for ${JSON.stringify(q)}`);
}

describe('parseStatsWindow (APD-AC5)', () => {
  it('no parameter means 30 days ending today', () => {
    const w = parse({});
    // 30 whole UTC days: Nov 21 .. Dec 20
    expect(w).toMatchObject({ kind: 'preset', presetDays: 30, days: 30, from: '2026-11-21', to: '2026-12-20', endsNow: true });
    expect(iso(w.start)).toBe('2026-11-21T00:00:00.000Z');
  });

  it('presets cover whole UTC days with an inclusive start and an exclusive end', () => {
    for (const d of [1, 7, 30, 90] as const) {
      const w = parse({ days: String(d) });
      // the first instant of the first day, `d` days including today
      expect(w.start.getTime()).toBe(Date.UTC(2026, 11, 20) - (d - 1) * DAY);
      expect(w).toMatchObject({ kind: 'preset', presetDays: d, days: d, to: '2026-12-20' });
    }
    // past custom range: ends at the start of the day after To, exclusive
    const past = parse({ from: '2026-12-01', to: '2026-12-10' });
    expect(iso(past.start)).toBe('2026-12-01T00:00:00.000Z');
    expect(iso(past.end)).toBe('2026-12-11T00:00:00.000Z');
    expect(past).toMatchObject({ kind: 'custom', presetDays: null, days: 10, endsNow: false });
  });

  it('1-day and 366-day custom ranges', () => {
    // From = To = a past day is one whole day
    expect(parse({ from: '2026-12-05', to: '2026-12-05' }).days).toBe(1);
    // 366 days is the longest allowed range (2025-12-20 .. 2026-12-20 is 366 days inclusive)
    const long = parse({ from: '2025-12-20', to: '2026-12-20' });
    expect(long.days).toBe(366);
    expect(long.seriesUnit).toBe('week');
  });

  it('a window that includes today ends at the request time', () => {
    // preset and custom ranges ending today stop at now, not at midnight
    expect(iso(parse({ days: '7' }).end)).toBe(iso(NOW));
    expect(iso(parse({ from: '2026-12-15', to: '2026-12-20' }).end)).toBe(iso(NOW));
    // the nominal end is still the next midnight
    expect(iso(parse({ days: '1' }).nominalEnd)).toBe('2026-12-21T00:00:00.000Z');
  });

  it('the previous span has the same length immediately before the start', () => {
    const now = parse({ days: '1' });
    // today so far is 12 h; the previous span is the 12 h before 00:00
    expect(iso(now.previousStart)).toBe('2026-12-19T12:00:00.000Z');
    const past = parse({ from: '2026-12-01', to: '2026-12-10' });
    // 10 whole days before Dec 1
    expect(iso(past.previousStart)).toBe('2026-11-21T00:00:00.000Z');
    for (const w of [now, past, parse({ days: '30' })]) {
      // equal lengths: start - previousStart === end - start
      expect(w.start.getTime() - w.previousStart.getTime()).toBe(w.end.getTime() - w.start.getTime());
    }
  });

  it('rejects days=14, days with from, from without to, To before From, To after today, 367 days, an unreal date and a repeated parameter with invalid_window naming the parameter', () => {
    const cases: Array<[RawWindowQuery, string]> = [
      [{ days: '14' }, 'days'],
      [{ days: '' }, 'days'],
      [{ days: '7', from: '2026-12-01' }, 'days'],
      [{ days: '7', to: '2026-12-01' }, 'days'],
      [{ from: '2026-12-01' }, 'to'],
      [{ to: '2026-12-01' }, 'from'],
      [{ from: '2026-12-10', to: '2026-12-01' }, 'from'],
      [{ from: '2026-12-10', to: '2026-12-21' }, 'to'],
      [{ from: '2025-12-19', to: '2026-12-20' }, 'from'], // 367 days
      [{ from: '2026-02-30', to: '2026-03-02' }, 'from'],
      [{ from: '0001-01-01', to: '0001-01-01' }, 'from'], // before the earliest storable date
      [{ from: '1969-12-31', to: '1970-01-02' }, 'from'],
      [{ from: '2026-12-1', to: '2026-12-10' }, 'from'],
      [{ from: '2026-12-01', to: '2026-13-01' }, 'to'],
      [{ days: ['7', '30'] }, 'days'],
      [{ from: ['2026-12-01', '2026-12-02'], to: '2026-12-10' }, 'from'],
    ];
    for (const [query, param] of cases) {
      const err = failure(query);
      // 400, the code the client and the spec rely on, and the offending parameter named
      expect({ query, status: err.statusCode, code: err.code, details: err.details }).toEqual({
        query,
        status: 400,
        code: 'invalid_window',
        details: { param },
      });
    }
  });

  it('echoes the resolved window in the contract shape', () => {
    const contract = toContractWindow(parse({ days: '7' }));
    // validates against the shared StatsWindow contract
    expect(StatsWindow.safeParse(contract).success).toBe(true);
    expect(contract).toMatchObject({
      kind: 'preset',
      preset_days: 7,
      days: 7,
      from: '2026-12-14',
      to: '2026-12-20',
      start: '2026-12-14T00:00:00.000Z',
      end: NOW.toISOString(),
      ends_now: true,
      previous_start: '2026-12-07T12:00:00.000Z',
      series_unit: 'day',
    });
  });
});

describe('series (E4)', () => {
  const none: Array<{ ranAt: Date }> = [];

  it('series unit and bucket counts (≤ 48 hours, ≤ 90 days, ≤ 54 weeks)', () => {
    const hours = runsSeries(none, parse({ days: '1' }));
    // 1 day ending at 12:00 now: hour buckets 00:00 .. 11:00; the one starting at now is omitted
    expect(parse({ days: '1' }).seriesUnit).toBe('hour');
    expect(hours).toHaveLength(12);
    expect(hours[0]!.start).toBe('2026-12-20T00:00:00.000Z');
    // a 2-day past range is the most hourly buckets allowed
    expect(runsSeries(none, parse({ from: '2026-12-01', to: '2026-12-02' }))).toHaveLength(48);

    const days = runsSeries(none, parse({ days: '90' }));
    expect(parse({ days: '90' }).seriesUnit).toBe('day');
    expect(days).toHaveLength(90);

    const longRange = parse({ from: '2025-12-20', to: '2026-12-20' });
    const weeks = runsSeries(none, longRange);
    // 366 days: week buckets start at the window start, then at each UTC Monday
    expect(weeks.length).toBeLessThanOrEqual(54);
    expect(weeks[0]!.start).toBe('2025-12-20T00:00:00.000Z');
    expect(weeks[1]!.start).toBe('2025-12-22T00:00:00.000Z');
    expect(new Date(weeks.at(-1)!.start).getUTCDay()).toBe(1);
  });

  it('counts runs in their bucket and leaves out runs outside [start, end)', () => {
    const w = parse({ days: '7' });
    const runs = [
      { ranAt: new Date('2026-12-20T09:00:00Z') }, // today
      { ranAt: new Date('2026-12-20T00:00:00Z') }, // first instant of today
      { ranAt: new Date('2026-12-14T00:00:00Z') }, // first instant of the window
      { ranAt: new Date('2026-12-13T23:59:59Z') }, // before the window
      { ranAt: new Date('2026-12-20T12:00:00Z') }, // exactly at the exclusive end
    ];
    const series = runsSeries(runs, w);
    // 7 days; two runs today, one on the first day, the two outside runs not counted
    expect(series.map((p) => p.value)).toEqual([1, 0, 0, 0, 0, 0, 2]);
  });
});

describe('severityBuckets (E5)', () => {
  const at = (s: string) => new Date(s);

  it('six equal severity parts with in_progress and upcoming', () => {
    const w = parse({ days: '1' });
    const buckets = severityBuckets(
      [
        { severity: 'CRITICAL', at: at('2026-12-20T00:00:00Z') }, // first part
        { severity: 'warning', at: at('2026-12-20T11:59:00Z') }, // third part (08:00-12:00), case ignored
        { severity: 'SUGGESTION', at: at('2026-12-20T12:00:00Z') }, // at the exclusive end: not counted
        { severity: 'CRITICAL', at: at('2026-12-19T23:59:00Z') }, // before the window
      ],
      w,
    );
    // six 4-hour parts of the nominal day; now (12:00) starts the fourth part
    expect(buckets.map((b) => b.start.slice(11, 16))).toEqual(['00:00', '04:00', '08:00', '12:00', '16:00', '20:00']);
    expect(buckets[5]!.end).toBe('2026-12-21T00:00:00.000Z');
    expect(buckets.map((b) => b.in_progress)).toEqual([false, false, false, true, false, false]);
    expect(buckets.map((b) => b.upcoming)).toEqual([false, false, false, false, true, true]);
    expect(buckets[0]).toMatchObject({ CRITICAL: 1, WARNING: 0 });
    expect(buckets[2]).toMatchObject({ WARNING: 1 });
    // the part that starts at now is the in-progress one and is empty
    expect(buckets[3]).toMatchObject({ CRITICAL: 0, WARNING: 0, SUGGESTION: 0 });
  });

  it('a past range has no in-progress or upcoming part', () => {
    const buckets = severityBuckets([], parse({ from: '2026-12-01', to: '2026-12-06' }));
    // 6 days -> one day each; everything is in the past
    expect(buckets.map((b) => b.start.slice(0, 10))).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(buckets.some((b) => b.in_progress || b.upcoming)).toBe(false);
  });
});
