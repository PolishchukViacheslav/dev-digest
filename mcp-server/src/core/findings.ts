/**
 * Picks the review(s) an agent asked about and cuts each down to what the next
 * step needs: verdict, totals and the findings themselves (severity, title,
 * file, start/end line, rationale, suggestion). Prompts, traces and evidence
 * blobs stay in DevDigest. run_agent_on_pr and get_findings share this shape.
 */
import type { ApiFinding, ApiReview, ApiSeverity } from '../api/types.js';

export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const satisfies readonly ApiSeverity[];
const RANK: Record<ApiSeverity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };
const TITLE_CHARS = 160;
const RATIONALE_CHARS = 600;
const SUGGESTION_CHARS = 600;
const SUMMARY_CHARS = 400;

export interface ReviewQuery {
  runId?: string;
  agentId?: string;
}

const newestFirst = (a: ApiReview, b: ApiReview) => Date.parse(b.created_at) - Date.parse(a.created_at);

/** Every review matching the query, newest first (a run id matches at most one). */
export function matchReviews(reviews: ApiReview[], q: ReviewQuery): ApiReview[] {
  if (q.runId) return reviews.filter((r) => r.run_id === q.runId);
  return reviews.filter((r) => !q.agentId || r.agent_id === q.agentId).sort(newestFirst);
}

/** The review of a specific run, or the latest review (by created_at) of an agent / of anyone. */
export function pickReview(reviews: ApiReview[], q: ReviewQuery): ApiReview | undefined {
  return matchReviews(reviews, q)[0];
}

export interface ReviewFinding {
  severity: ApiSeverity;
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale: string;
  suggestion: string | null;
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

const live = (review: ApiReview) => review.findings.filter((f) => !f.dismissed_at);

/** Counts of the live (not dismissed) findings, per severity. */
export function countFindings(review: ApiReview): SeverityCounts {
  const l = live(review);
  return {
    critical: l.filter((f) => f.severity === 'CRITICAL').length,
    warning: l.filter((f) => f.severity === 'WARNING').length,
    suggestion: l.filter((f) => f.severity === 'SUGGESTION').length,
  };
}

function toFinding(f: ApiFinding): ReviewFinding {
  const suggestion = f.suggestion?.trim();
  return {
    severity: f.severity,
    title: clip(f.title, TITLE_CHARS),
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line || f.start_line,
    rationale: clip(f.rationale, RATIONALE_CHARS),
    suggestion: suggestion ? clip(suggestion, SUGGESTION_CHARS) : null,
  };
}

export interface ShapeOptions {
  minSeverity: ApiSeverity;
  limit: number;
}

/** Live findings at or above minSeverity, most severe first, capped at limit. */
export function shapeFindings(review: ApiReview, opts: ShapeOptions): { findings: ReviewFinding[]; omitted: number } {
  const picked = live(review)
    .filter((f) => RANK[f.severity] <= RANK[opts.minSeverity])
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.file.localeCompare(b.file) || a.start_line - b.start_line);
  return {
    findings: picked.slice(0, opts.limit).map(toFinding),
    omitted: Math.max(0, picked.length - opts.limit),
  };
}

export function clipSummary(summary: string): string {
  return clip(summary, SUMMARY_CHARS);
}

/** One review as the tools return it: verdict, totals and its findings. */
export function shapeReview(review: ApiReview, opts: ShapeOptions) {
  const { findings, omitted } = shapeFindings(review, opts);
  return {
    run_id: review.run_id,
    agent: review.agent_name,
    reviewed_at: review.created_at,
    verdict: review.verdict,
    score: review.score,
    summary: clipSummary(review.summary),
    total_findings: live(review).length,
    counts: countFindings(review),
    findings,
    omitted,
  };
}
