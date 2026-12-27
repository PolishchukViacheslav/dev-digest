/**
 * Stats window resolution — pure. Both stats routes resolve the query here, before any
 * query runs (APD-AC5, E2–E4); the service receives a typed ResolvedWindow and never
 * re-validates (R6).
 */

import type { StatsWindow } from '@devdigest/shared';
import { AppError } from '../../../platform/errors.js';
import {
  DAY_MS,
  STATS_WINDOW_DEFAULT_DAYS,
  STATS_WINDOW_EARLIEST_DATE,
  STATS_WINDOW_MAX_DAYS,
  STATS_WINDOW_PRESETS,
} from '../constants.js';

export type PresetDays = (typeof STATS_WINDOW_PRESETS)[number];
export type SeriesUnit = 'hour' | 'day' | 'week';

export interface ResolvedWindow {
  kind: 'preset' | 'custom';
  presetDays: PresetDays | null;
  /** Whole UTC days from `from` through `to`, inclusive. */
  days: number;
  /** YYYY-MM-DD (UTC), inclusive. */
  from: string;
  to: string;
  /** From 00:00 UTC (inclusive). */
  start: Date;
  /** Exclusive: the request time when the window includes today, else the day after `to`. */
  end: Date;
  endsNow: boolean;
  /** The previous span has the same length as `start … end` and ends at `start` (E2). */
  previousStart: Date;
  /** The day after `to` 00:00 UTC, even when today is not over (splits the severity buckets, E5). */
  nominalEnd: Date;
  seriesUnit: SeriesUnit;
  now: Date;
}

/** One query parameter as Fastify hands it over: absent, a string, or repeated. */
export type RawWindowParam = string | string[] | undefined;
export interface RawWindowQuery {
  days?: RawWindowParam;
  from?: RawWindowParam;
  to?: RawWindowParam;
}

type WindowParam = 'days' | 'from' | 'to';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function invalid(param: WindowParam, rule: string): never {
  throw new AppError('invalid_window', rule, 400, { param });
}

function single(name: WindowParam, value: RawWindowParam): string | undefined {
  if (Array.isArray(value)) invalid(name, `${name} may be given only once`);
  return value;
}

function dayOf(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function dayString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** A real calendar date: 2026-02-30 and 2026-13-01 are refused. */
function parseDate(name: 'from' | 'to', value: string): Date {
  const d = DATE_RE.test(value) ? dayOf(value) : null;
  if (d === null || Number.isNaN(d.getTime()) || dayString(d) !== value) {
    return invalid(name, `${name} must be a real date written YYYY-MM-DD`);
  }
  return d;
}

function seriesUnitFor(days: number): SeriesUnit {
  if (days <= 2) return 'hour';
  return days <= 90 ? 'day' : 'week';
}

/**
 * Resolve `days` XOR `from`+`to` (no parameter = 30 days) against `now`. Throws
 * `AppError('invalid_window', rule, 400, { param })` for every other parameter set.
 */
export function parseStatsWindow(query: RawWindowQuery, now: Date): ResolvedWindow {
  const days = single('days', query.days);
  const from = single('from', query.from);
  const to = single('to', query.to);

  const todayStart = dayOf(dayString(now));

  let kind: ResolvedWindow['kind'];
  let presetDays: PresetDays | null = null;
  let start: Date;
  let toDay: Date;

  if (days !== undefined) {
    if (from !== undefined || to !== undefined) invalid('days', 'days cannot be combined with from or to');
    const preset = STATS_WINDOW_PRESETS.find((p) => String(p) === days);
    if (preset === undefined) return invalid('days', `days must be one of ${STATS_WINDOW_PRESETS.join(', ')}`);
    kind = 'preset';
    presetDays = preset;
    toDay = todayStart;
    start = new Date(todayStart.getTime() - (preset - 1) * DAY_MS);
  } else if (from !== undefined || to !== undefined) {
    if (from === undefined) return invalid('from', 'to needs from');
    if (to === undefined) return invalid('to', 'from needs to');
    start = parseDate('from', from);
    toDay = parseDate('to', to);
    // Earlier years cannot be stored as timestamps; refusing them here keeps every bad window a 400.
    if (from < STATS_WINDOW_EARLIEST_DATE) invalid('from', `from must not be before ${STATS_WINDOW_EARLIEST_DATE}`);
    if (start.getTime() > toDay.getTime()) invalid('from', 'from must not be after to');
    if (toDay.getTime() > todayStart.getTime()) invalid('to', 'to must not be after today (UTC)');
    if ((toDay.getTime() - start.getTime()) / DAY_MS + 1 > STATS_WINDOW_MAX_DAYS) {
      invalid('from', `a range may span at most ${STATS_WINDOW_MAX_DAYS} days`);
    }
    kind = 'custom';
  } else {
    kind = 'preset';
    presetDays = STATS_WINDOW_DEFAULT_DAYS as PresetDays;
    toDay = todayStart;
    start = new Date(todayStart.getTime() - (STATS_WINDOW_DEFAULT_DAYS - 1) * DAY_MS);
  }

  const windowDays = Math.round((toDay.getTime() - start.getTime()) / DAY_MS) + 1;
  const nominalEnd = new Date(toDay.getTime() + DAY_MS);
  const endsNow = toDay.getTime() === todayStart.getTime();
  const end = endsNow ? now : nominalEnd;
  return {
    kind,
    presetDays,
    days: windowDays,
    from: dayString(start),
    to: dayString(toDay),
    start,
    end,
    endsNow,
    previousStart: new Date(start.getTime() - (end.getTime() - start.getTime())),
    nominalEnd,
    seriesUnit: seriesUnitFor(windowDays),
    now,
  };
}

export function toContractWindow(w: ResolvedWindow): StatsWindow {
  return {
    kind: w.kind,
    preset_days: w.presetDays,
    days: w.days,
    from: w.from,
    to: w.to,
    start: w.start.toISOString(),
    end: w.end.toISOString(),
    ends_now: w.endsNow,
    previous_start: w.previousStart.toISOString(),
    series_unit: w.seriesUnit,
  };
}
