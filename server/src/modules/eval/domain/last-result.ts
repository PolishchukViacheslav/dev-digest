/** Latest outcome per case: the newer of the owner's latest finished suite run and its single-case runs. Pure. */
import type { CaseStatus, ErrorReason } from './types.js';

export interface ResultLike {
  case_id: string;
  status: CaseStatus;
  error: ErrorReason | null;
  findings: { matches: boolean }[];
  duration_ms: number;
  cost_usd: number | null;
}

export interface LastResultLike {
  run_id: string;
  status: CaseStatus;
  error: ErrorReason | null;
  matches: number;
  findings: number;
  duration_ms: number;
  cost_usd: number | null;
  finished_at: string;
}

function toLast(runId: string, finishedAt: string, r: ResultLike): LastResultLike {
  return {
    run_id: runId,
    status: r.status,
    error: r.error,
    matches: r.findings.filter((f) => f.matches).length,
    findings: r.findings.length,
    duration_ms: r.duration_ms,
    cost_usd: r.cost_usd,
    finished_at: finishedAt,
  };
}

/** Case id → latest outcome. On equal finish times the single-case run wins (it ran that case on its own). */
export function latestResults(
  suite: { runId: string; finishedAt: string; results: ResultLike[] } | null,
  caseRuns: { runId: string; finishedAt: string; result: ResultLike }[],
): Map<string, LastResultLike> {
  const out = new Map<string, LastResultLike>();
  for (const r of suite?.results ?? []) out.set(r.case_id, toLast(suite!.runId, suite!.finishedAt, r));
  for (const c of caseRuns) {
    const current = out.get(c.result.case_id);
    if (!current || Date.parse(c.finishedAt) >= Date.parse(current.finished_at)) {
      out.set(c.result.case_id, toLast(c.runId, c.finishedAt, c.result));
    }
  }
  return out;
}
