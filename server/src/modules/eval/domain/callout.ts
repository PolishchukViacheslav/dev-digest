import { deltaPts } from './metrics.js';
import type { CaseStatus, MetricsLike, RunStatus } from './types.js';

/** What the callout rule needs from one run. */
export interface CalloutRunLike {
  status: RunStatus;
  agent_version: number;
  metrics: MetricsLike | null;
  results: { case_id: string; case_name: string; status: CaseStatus }[];
}

export type CalloutMetric = 'recall' | 'precision' | 'citation_pass_rate';

export interface CalloutLike {
  metric: CalloutMetric;
  /** Signed whole percentage points, head minus base: negative is a drop. */
  delta_pts: number;
  base_version: number;
  head_version: number;
  transitions: { case_name: string; from: CaseStatus; to: CaseStatus }[];
}

/** Metric order is the tie-break order (EP-AC30). */
const METRICS: CalloutMetric[] = ['recall', 'precision', 'citation_pass_rate'];
const MIN_ABS_DELTA_PTS = 1;
const MAX_TRANSITIONS = 5;

/**
 * Callout rule: compares the two latest finished runs (input is newest first), picks the metric with the largest
 * absolute delta (ties: recall, precision, citation) and returns null when every |delta| < 1 pt. Cases are named
 * only when their outcome changed between the two runs (never a guess).
 */
export function computeCallout(runsNewestFirst: CalloutRunLike[]): CalloutLike | null {
  const finished = runsNewestFirst.filter((r) => r.status !== 'running');
  const head = finished[0];
  const base = finished[1];
  if (!head || !base || !head.metrics || !base.metrics) return null;

  let best: { metric: CalloutMetric; delta: number } | null = null;
  for (const metric of METRICS) {
    const delta = deltaPts(head.metrics[metric], base.metrics[metric]);
    if (delta === null || Math.abs(delta) < MIN_ABS_DELTA_PTS) continue;
    if (best === null || Math.abs(delta) > Math.abs(best.delta)) best = { metric, delta };
  }
  if (best === null) return null;

  const baseResults = new Map(base.results.map((r) => [r.case_id, r]));
  const transitions = head.results
    .flatMap((h) => {
      const b = baseResults.get(h.case_id);
      return b !== undefined && b.status !== h.status ? [{ case_name: h.case_name, from: b.status, to: h.status }] : [];
    })
    .slice(0, MAX_TRANSITIONS);

  return {
    metric: best.metric,
    delta_pts: best.delta,
    base_version: base.agent_version,
    head_version: head.agent_version,
    transitions,
  };
}
