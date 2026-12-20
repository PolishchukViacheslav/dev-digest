import type { CaseCounts, MetricsLike } from './types.js';

function ratio(n: number, d: number): number | null {
  return d === 0 ? null : n / d;
}

/** Metrics over scored cases (errored excluded). Null on a zero divisor. */
export function computeMetrics(counts: CaseCounts[]): MetricsLike {
  const scored = counts.filter((c) => c.status !== 'errored');
  const mustFind = scored.filter((c) => c.type === 'must_find');
  const mustNot = scored.filter((c) => c.type === 'must_not_flag');
  const tp = mustFind.filter((c) => c.matched >= 1).length;
  const fp = mustNot.filter((c) => c.matched >= 1).length;
  const kept = scored.reduce((n, c) => n + c.kept, 0);
  const dropped = scored.reduce((n, c) => n + c.dropped, 0);
  return {
    recall: ratio(mustFind.filter((c) => c.status === 'passed').length, mustFind.length),
    precision: ratio(tp, tp + fp),
    citation_pass_rate: ratio(kept, kept + dropped),
    passed: scored.filter((c) => c.status === 'passed').length,
    scored: scored.length,
    errored: counts.length - scored.length,
    must_find_total: mustFind.length,
    must_not_flag_total: mustNot.length,
    findings_kept: kept,
    invalid_citations: dropped,
  };
}

/** Percentage-point delta of rounded integer percentages; null if either side is null. */
export function deltaPts(head: number | null, base: number | null): number | null {
  if (head === null || base === null) return null;
  return Math.round(head * 100) - Math.round(base * 100);
}

export function runStatus(counts: { status: string }[]): 'completed' | 'failed' {
  return counts.some((c) => c.status !== 'errored') ? 'completed' : 'failed';
}

/** Sum of executed (non-errored) case costs; null if any is unknown or nothing executed. */
export function runCost(results: { status: string; cost_usd: number | null }[]): number | null {
  const executed = results.filter((r) => r.status !== 'errored');
  if (executed.length === 0) return null;
  let sum = 0;
  for (const r of executed) {
    if (r.cost_usd === null) return null;
    sum += r.cost_usd;
  }
  return sum;
}
