/** Structural input types of the eval domain. Field names follow the spec's Contracts block. */

export type ExpectationType = 'must_find' | 'must_not_flag';
export type CaseStatus = 'passed' | 'failed' | 'errored';
export type ErrorReason = 'provider_error' | 'timeout' | 'invalid_output' | 'budget_exceeded' | 'run_timeout';
export type RunStatus = 'running' | 'completed' | 'failed';

export interface ExpectationLike {
  type: ExpectationType;
  file: string;
  start_line: number;
  end_line: number;
}

export interface FrozenInputLike {
  diff: string;
  files: string[];
  pr: { title: string; description: string };
}

export interface FindingLike {
  file: string;
  start_line: number;
  end_line: number;
  severity: string;
  category: string;
  title: string;
}

/** What one case contributes to run metrics (uncapped counts). */
export interface CaseCounts {
  type: ExpectationType;
  status: CaseStatus;
  /** Kept findings matching the expectation. */
  matched: number;
  kept: number;
  dropped: number;
}

export interface MetricsLike {
  recall: number | null;
  precision: number | null;
  citation_pass_rate: number | null;
  passed: number;
  scored: number;
  errored: number;
  must_find_total: number;
  must_not_flag_total: number;
  findings_kept: number;
  invalid_citations: number;
}
