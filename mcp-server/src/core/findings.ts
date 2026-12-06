/**
 * Picks the review an agent asked about and cuts it down to what the next step
 * needs: verdict, counts and the findings (severity, file, lines, title, a short
 * explanation). Prompts, traces and evidence blobs stay in DevDigest.
 */
import type { ApiFinding, ApiReview, ApiSeverity } from '../api/types.js';

export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const satisfies readonly ApiSeverity[];
const RANK: Record<ApiSeverity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };
const EXPLANATION_CHARS = 280;
const SUMMARY_CHARS = 400;

export interface ReviewQuery {
  runId?: string;
  agentId?: string;
}

/** The review of a specific run, or the latest review (by created_at) of an agent / of anyone. */
export function pickReview(reviews: ApiReview[], q: ReviewQuery): ApiReview | undefined {
  if (q.runId) return reviews.find((r) => r.run_id === q.runId);
  return reviews
    .filter((r) => !q.agentId || r.agent_id === q.agentId)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
}

export interface CompactFinding {
  severity: ApiSeverity;
  title: string;
  file: string;
  lines: string;
  explanation: string;
}

export interface SeverityCounts {
  critical: number;
  warning: number;
  suggestion: number;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

function lines(f: ApiFinding): string {
  return f.end_line && f.end_line !== f.start_line ? `${f.start_line}-${f.end_line}` : String(f.start_line);
}

/** Counts of the live (not dismissed) findings, per severity. */
export function countFindings(review: ApiReview): SeverityCounts {
  const live = review.findings.filter((f) => !f.dismissed_at);
  return {
    critical: live.filter((f) => f.severity === 'CRITICAL').length,
    warning: live.filter((f) => f.severity === 'WARNING').length,
    suggestion: live.filter((f) => f.severity === 'SUGGESTION').length,
  };
}

export interface ShapeOptions {
  minSeverity: ApiSeverity;
  limit: number;
}

/** Live findings at or above minSeverity, most severe first, capped at limit. */
export function shapeFindings(review: ApiReview, opts: ShapeOptions): { findings: CompactFinding[]; omitted: number } {
  const picked = review.findings
    .filter((f) => !f.dismissed_at && RANK[f.severity] <= RANK[opts.minSeverity])
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.file.localeCompare(b.file) || a.start_line - b.start_line);
  return {
    findings: picked.slice(0, opts.limit).map((f) => ({
      severity: f.severity,
      title: clip(f.title, 160),
      file: f.file,
      lines: lines(f),
      explanation: clip(f.rationale, EXPLANATION_CHARS),
    })),
    omitted: Math.max(0, picked.length - opts.limit),
  };
}

export function clipSummary(summary: string): string {
  return clip(summary, SUMMARY_CHARS);
}
