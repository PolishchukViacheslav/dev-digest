import { MAX_STORED_DROPPED, MAX_STORED_FINDINGS } from '../constants.js';
import type { CaseCounts, CaseStatus, ErrorReason, ExpectationLike, FindingLike } from './types.js';

/** M1: exact file, inclusive line overlap after min/max normalising. */
export function matches(f: FindingLike, e: ExpectationLike): boolean {
  if (f.file !== e.file) return false;
  const fLo = Math.min(f.start_line, f.end_line);
  const fHi = Math.max(f.start_line, f.end_line);
  const eLo = Math.min(e.start_line, e.end_line);
  const eHi = Math.max(e.start_line, e.end_line);
  return Math.max(fLo, eLo) <= Math.min(fHi, eHi);
}

export type ResultFinding<F extends FindingLike> = Pick<
  F,
  'file' | 'start_line' | 'end_line' | 'severity' | 'category' | 'title'
> & { matches: boolean };

export interface ResultDropped<R extends string = string> {
  file: string;
  start_line: number;
  end_line: number;
  reason: R;
}

/** `EvalCaseResult`-shaped. */
export interface CaseResultLike<F extends FindingLike, E extends ExpectationLike, R extends string = string> {
  case_id: string;
  case_name: string;
  expectation: E;
  status: CaseStatus;
  error: ErrorReason | null;
  findings: ResultFinding<F>[];
  dropped: ResultDropped<R>[];
  tokens_in: number;
  tokens_out: number;
  cost_usd: number | null;
  duration_ms: number;
}

export interface ScoreCaseInput<F extends FindingLike, E extends ExpectationLike, R extends string = string> {
  caseId: string;
  caseName: string;
  expectation: E;
  /** Only findings the grounding gate kept. */
  kept: F[];
  dropped: { finding: F; reason: R }[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
}

export function scoreCase<F extends FindingLike, E extends ExpectationLike, R extends string = string>(
  input: ScoreCaseInput<F, E, R>,
): { result: CaseResultLike<F, E, R>; counts: CaseCounts } {
  const { expectation } = input;
  const all: ResultFinding<F>[] = input.kept.map((f) => ({
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
    severity: f.severity,
    category: f.category,
    title: f.title,
    matches: matches(f, expectation),
  }));
  const matched = all.filter((f) => f.matches).length;
  const passed = expectation.type === 'must_find' ? matched >= 1 : matched === 0;
  // Matching findings first (stable), so a cap never hides a match.
  const sorted = [...all.filter((f) => f.matches), ...all.filter((f) => !f.matches)];
  return {
    result: {
      case_id: input.caseId,
      case_name: input.caseName,
      expectation,
      status: passed ? 'passed' : 'failed',
      error: null,
      findings: sorted.slice(0, MAX_STORED_FINDINGS),
      dropped: input.dropped.slice(0, MAX_STORED_DROPPED).map((d) => ({
        file: d.finding.file,
        start_line: d.finding.start_line,
        end_line: d.finding.end_line,
        reason: d.reason,
      })),
      tokens_in: input.tokensIn,
      tokens_out: input.tokensOut,
      cost_usd: input.costUsd,
      duration_ms: input.durationMs,
    },
    counts: {
      type: expectation.type,
      status: passed ? 'passed' : 'failed',
      matched,
      kept: input.kept.length,
      dropped: input.dropped.length,
    },
  };
}

/** An errored case: no findings, nothing scored. */
export function erroredCase<E extends ExpectationLike>(
  caseRef: { id: string; name: string; expectation: E },
  reason: ErrorReason,
  durationMs: number,
): CaseResultLike<FindingLike, E> {
  return {
    case_id: caseRef.id,
    case_name: caseRef.name,
    expectation: caseRef.expectation,
    status: 'errored',
    error: reason,
    findings: [],
    dropped: [],
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: null,
    duration_ms: durationMs,
  };
}

export function lastResultOf(result: { status: CaseStatus; findings: { matches: boolean }[] }): {
  status: CaseStatus;
  matches: number;
  findings: number;
} {
  return {
    status: result.status,
    matches: result.findings.filter((f) => f.matches).length,
    findings: result.findings.length,
  };
}
