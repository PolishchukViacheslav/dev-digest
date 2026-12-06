/**
 * The slice of DevDigest API responses this server reads. Only the fields the
 * tools use are declared; the API may return more. The source of truth for the
 * full shapes is server/src/vendor/shared/contracts (kept out of this package on
 * purpose: it is a separate install with its own zod major).
 */

export interface ApiRepo {
  id: string;
  owner: string;
  name: string;
  full_name: string;
}

export interface ApiAgent {
  id: string;
  name: string;
  description: string;
  provider: string;
  model: string;
  enabled: boolean;
}

export interface ApiPull {
  id?: string | null;
  number: number;
  title: string;
  status: string;
  head_sha: string;
}

export interface ApiPullDetail extends ApiPull {
  files: { path: string }[];
}

export interface ApiStartedRun {
  run_id: string;
  agent_id: string;
  agent_name: string;
}

export interface ApiRunSummary {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  status: string | null; // running | done | failed | cancelled
  error: string | null;
  duration_ms: number | null;
  findings_count: number | null;
  ran_at: string | null;
}

export type ApiSeverity = 'CRITICAL' | 'WARNING' | 'SUGGESTION';

export interface ApiFinding {
  id: string;
  severity: ApiSeverity;
  category: string;
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale: string;
  suggestion?: string | null;
  confidence: number;
  dismissed_at?: string | null;
}

export interface ApiReview {
  id: string;
  run_id: string | null;
  agent_id: string | null;
  agent_name: string | null;
  verdict: string;
  summary: string;
  score: number | null;
  created_at: string;
  findings: ApiFinding[];
}

export interface ApiConventionCandidate {
  id: string;
  rule: string;
  category: string;
  status: string; // pending | accepted | rejected …
  accepted: boolean;
  confidence: number;
  evidence_path: string;
  evidence_start_line: number;
  evidence_end_line: number;
}

export interface ApiConventions {
  last_scan_at: string | null;
  candidates: ApiConventionCandidate[];
}

/** GET /pulls/:id/blast — BlastRadiusResponse in server/src/vendor/shared/contracts/brief.ts. */
export interface ApiBlastRadius {
  changed_symbols: { name: string; file: string; kind: string }[];
  downstream: {
    symbol: string;
    file: string;
    rank: number;
    callers: { name: string; file: string; line: number; rank: number; endpoints: string[]; crons: string[] }[];
    endpoints_affected: string[];
    crons_affected: string[];
  }[];
  summary: string;
  counts: { symbols: number; callers: number; endpoints: number; crons: number };
  degraded: boolean;
  reason: string | null;
  indexed_sha: string | null;
}
