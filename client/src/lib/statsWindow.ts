/* statsWindow — the stats window as the page URL carries it (`days=<n>` or `from=&to=`), its
   validation (same rules as the server's window parser), and the caption/picker label parts.
   Pure: no React, no I/O, no 'use client'. All boundaries are UTC calendar days (spec E3). */
import {
  STATS_WINDOW_DEFAULT_DAYS,
  STATS_WINDOW_EARLIEST_DATE,
  STATS_WINDOW_MAX_DAYS,
  STATS_WINDOW_PRESETS,
  type StatsWindow,
} from "@devdigest/shared";

export type StatsPresetDays = (typeof STATS_WINDOW_PRESETS)[number];

/** A window the user chose: a preset, or an inclusive UTC calendar-date range. */
export type StatsWindowParam = { days: StatsPresetDays } | { from: string; to: string };

export const DEFAULT_STATS_WINDOW: StatsWindowParam = { days: STATS_WINDOW_DEFAULT_DAYS as StatsPresetDays };

/** The agent cards always cover the last 30 days (DC-6), whatever the page window is. */
export const CARD_STATS_WINDOW: StatsWindowParam = { days: 30 };

/** Why a custom range is rejected. */
export type RangeProblem = "date" | "order" | "future" | "tooLong";

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC calendar date of `now` as YYYY-MM-DD. */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Milliseconds of 00:00 UTC of a real YYYY-MM-DD date; null when it does not parse or does not exist. */
function dayMs(iso: string): number | null {
  if (!ISO_DAY.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === iso ? ms : null;
}

/** `iso` moved by `delta` days (negative = earlier). */
export function shiftDay(iso: string, delta: number): string {
  const ms = dayMs(iso);
  return new Date((ms ?? Date.parse(`${todayUtc()}T00:00:00Z`)) + delta * DAY_MS).toISOString().slice(0, 10);
}

/** The first broken rule of a custom range, or null when it is valid. Same rules as the server:
 *  real dates, To not before From, To not after today (UTC), at most 366 days (inclusive). */
export function validateCustomRange(from: string, to: string, today: string): RangeProblem | null {
  const f = dayMs(from);
  const t = dayMs(to);
  if (f == null || t == null || from < STATS_WINDOW_EARLIEST_DATE) return "date";
  if (t < f) return "order";
  if (to > today) return "future";
  if ((t - f) / DAY_MS + 1 > STATS_WINDOW_MAX_DAYS) return "tooLong";
  return null;
}

const isPreset = (n: number): n is StatsPresetDays => (STATS_WINDOW_PRESETS as readonly number[]).includes(n);

/** The window in the page URL. Anything unusable (both forms, a repeated or unknown value, an invalid
 *  range) falls back to the default 30 days (APD-AC4). */
export function parseWindowSearchParams(
  search: { getAll(name: string): string[] },
  today: string = todayUtc(),
): StatsWindowParam {
  const days = search.getAll("days");
  const from = search.getAll("from");
  const to = search.getAll("to");
  if (days.length === 0 && from.length === 0 && to.length === 0) return DEFAULT_STATS_WINDOW;

  if (days.length === 1 && from.length === 0 && to.length === 0) {
    const n = Number(days[0]);
    return isPreset(n) && String(n) === days[0] ? { days: n } : DEFAULT_STATS_WINDOW;
  }
  const [f] = from;
  const [t] = to;
  if (days.length === 0 && from.length === 1 && to.length === 1 && f && t) {
    return validateCustomRange(f, t, today) == null ? { from: f, to: t } : DEFAULT_STATS_WINDOW;
  }
  return DEFAULT_STATS_WINDOW;
}

/** `base` (default empty) with the window written into it: `days`, or `from` + `to`, removing the other
 *  form. Every other parameter (tab, trace, sort, dir) is kept. */
export function windowSearchParams(
  param: StatsWindowParam,
  base: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  const next = new URLSearchParams(base);
  next.delete("days");
  next.delete("from");
  next.delete("to");
  if ("days" in param) {
    next.set("days", String(param.days));
  } else {
    next.set("from", param.from);
    next.set("to", param.to);
  }
  return next;
}

/** The request query string of a window: `days=30` or `from=2026-12-01&to=2026-12-10`. */
export function windowQueryString(param: StatsWindowParam): string {
  return windowSearchParams(param).toString();
}

/** "Dec 1", or "Dec 1, 2025" with the year. One UTC formatter for every date on these screens. */
export function formatUtcDay(iso: string, withYear = false): string {
  const ms = dayMs(iso.slice(0, 10));
  if (ms == null) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(ms));
}

/** A formatted date of a range edge, plus whether it is the 00:00 UTC start of a one-day preset. */
export interface CaptionParts {
  /** Set for a preset window ("30 days"); null for a custom range. */
  presetDays: number | null;
  start: string;
  /** The start carries the "00:00 UTC" time (a 1-day preset). */
  startAtMidnight: boolean;
  /** Formatted end date; null when the window runs up to now. */
  end: string | null;
}

/** Year shown only when an edge is not in the current UTC year. */
function showYear(isos: readonly string[], now: Date): boolean {
  const year = String(now.getUTCFullYear());
  return isos.some((d) => d.slice(0, 4) !== year);
}

/** What the caption beside the picker says for the window the server echoed:
 *  "30 days · Nov 28 – now", "1 day · Dec 27 00:00 UTC – now", "Dec 1 – Dec 10", "Dec 1 – now". */
export function captionParts(window: StatsWindow, now: Date = new Date()): CaptionParts {
  const withYear = showYear(window.ends_now ? [window.from] : [window.from, window.to], now);
  const preset = window.kind === "preset";
  return {
    presetDays: preset ? window.days : null,
    start: formatUtcDay(window.from, withYear),
    startAtMidnight: preset && window.days === 1,
    end: window.ends_now ? null : formatUtcDay(window.to, withYear),
  };
}

/** What the picker button says: a preset's day count, or the custom range's two dates. */
export interface PickerLabelParts {
  presetDays: number | null;
  start: string;
  end: string;
}

export function pickerLabel(param: StatsWindowParam, now: Date = new Date()): PickerLabelParts {
  if ("days" in param) return { presetDays: param.days, start: "", end: "" };
  const withYear = showYear([param.from, param.to], now);
  return {
    presetDays: null,
    start: formatUtcDay(param.from, withYear),
    end: formatUtcDay(param.to, withYear),
  };
}

/** Whether two params describe the same window. */
export function sameWindow(a: StatsWindowParam, b: StatsWindowParam): boolean {
  return windowQueryString(a) === windowQueryString(b);
}
