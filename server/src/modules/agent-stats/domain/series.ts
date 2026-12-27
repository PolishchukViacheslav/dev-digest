/**
 * Window series — pure. Runs per hour / day / week bucket (E4) and findings per severity in six
 * equal consecutive parts of the nominal window (E5).
 */

import type { SeriesPoint, SeverityBucket } from '@devdigest/shared';
import { DAY_MS, HOUR_MS, SEVERITY_BUCKETS } from '../constants.js';
import { severityOf, utcWeekStart, type StatsFinding, type StatsRun } from '../domain.js';
import type { ResolvedWindow } from './window.js';

/** Bucket start instants: hourly / daily from `start`; weekly from `start`, then every UTC Monday. */
function bucketStarts(w: ResolvedWindow): Date[] {
  const starts: Date[] = [];
  const limit = w.end.getTime();
  let t = w.start.getTime();
  const step = w.seriesUnit === 'hour' ? HOUR_MS : DAY_MS;
  if (w.seriesUnit === 'week') {
    starts.push(new Date(t));
    t = utcWeekStart(new Date(t)).getTime() + 7 * DAY_MS;
    for (; t < limit; t += 7 * DAY_MS) starts.push(new Date(t));
    return starts;
  }
  for (; t < limit; t += step) starts.push(new Date(t));
  return starts;
}

/** Runs per bucket of the window; buckets starting at or after the end (after now) are omitted. */
export function runsSeries(runs: Pick<StatsRun, 'ranAt'>[], w: ResolvedWindow): SeriesPoint[] {
  const starts = bucketStarts(w).map((d) => d.getTime());
  const counts = new Array<number>(starts.length).fill(0);
  for (const r of runs) {
    const at = r.ranAt.getTime();
    if (at < w.start.getTime() || at >= w.end.getTime()) continue;
    // last bucket starting at or before the run
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if ((starts[mid] as number) <= at) lo = mid;
      else hi = mid - 1;
    }
    counts[lo] = (counts[lo] ?? 0) + 1;
  }
  return starts.map((s, i) => ({ start: new Date(s).toISOString(), value: counts[i] ?? 0 }));
}

/**
 * Findings per severity in six equal parts of `[start, nominalEnd)`. The part containing now is
 * `in_progress`; parts starting after now are `upcoming` and empty.
 */
export function severityBuckets(findings: Pick<StatsFinding, 'severity' | 'at'>[], w: ResolvedWindow): SeverityBucket[] {
  const startMs = w.start.getTime();
  const span = w.nominalEnd.getTime() - startMs;
  const edges = Array.from({ length: SEVERITY_BUCKETS + 1 }, (_, i) =>
    i === SEVERITY_BUCKETS ? w.nominalEnd.getTime() : startMs + Math.round((span * i) / SEVERITY_BUCKETS),
  );
  const nowMs = w.now.getTime();
  const buckets: SeverityBucket[] = Array.from({ length: SEVERITY_BUCKETS }, (_, i) => {
    const bStart = edges[i] as number;
    const bEnd = edges[i + 1] as number;
    return {
      start: new Date(bStart).toISOString(),
      end: new Date(bEnd).toISOString(),
      in_progress: bStart <= nowMs && nowMs < bEnd,
      upcoming: bStart > nowMs,
      CRITICAL: 0,
      WARNING: 0,
      SUGGESTION: 0,
    };
  });
  for (const f of findings) {
    const s = severityOf(f.severity);
    const at = f.at.getTime();
    if (!s || at < startMs || at >= w.end.getTime()) continue;
    for (let i = 0; i < SEVERITY_BUCKETS; i++) {
      if (at >= (edges[i] as number) && at < (edges[i + 1] as number)) {
        (buckets[i] as SeverityBucket)[s]++;
        break;
      }
    }
  }
  return buckets;
}
