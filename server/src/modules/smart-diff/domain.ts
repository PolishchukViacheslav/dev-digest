import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';
import { SMART_DIFF_ROLE_ORDER } from './constants.js';
import { classifyFile } from './helpers.js';

/** A changed file of the PR, in GitHub order. */
export interface SmartDiffSourceFile {
  path: string;
  additions: number;
  deletions: number;
}

/** Where a finding points: the file and its first cited line. */
export interface FindingAnchor {
  file: string;
  startLine: number;
}

/** One persisted review (kind 'review') with the anchors of its findings. */
export interface ReviewAnchors {
  agentId: string | null;
  createdAt: Date;
  findings: FindingAnchor[];
}

/** Everything the smart diff of one PR is built from. */
export interface SmartDiffSource {
  files: SmartDiffSourceFile[];
  reviews: ReviewAnchors[];
}

/**
 * The newest review of each agent (reviews without an agent share one bucket).
 * "Run all" leaves one review per agent, and a re-run replaces only that agent's
 * findings. Input order is not trusted.
 */
export function selectLatestReviewPerAgent(reviews: readonly ReviewAnchors[]): ReviewAnchors[] {
  const newestFirst = [...reviews].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const seen = new Set<string | null>();
  const out: ReviewAnchors[] = [];
  for (const review of newestFirst) {
    if (seen.has(review.agentId)) continue;
    seen.add(review.agentId);
    out.push(review);
  }
  return out;
}

/**
 * All five groups in display order (empty ones keep `files: []`), GitHub order
 * inside a group. `finding_lines` = sorted, de-duplicated `startLine`s of the
 * anchors that point at the file; anchors for files outside the PR are ignored.
 * The split suggestion is a placeholder: no model call decides it yet.
 */
export function buildSmartDiff(
  files: readonly SmartDiffSourceFile[],
  anchors: readonly FindingAnchor[],
): SmartDiff {
  const linesByFile = new Map<string, Set<number>>();
  for (const a of anchors) {
    const lines = linesByFile.get(a.file) ?? new Set<number>();
    lines.add(a.startLine);
    linesByFile.set(a.file, lines);
  }

  const byRole = new Map<SmartDiffRole, SmartDiffFile[]>(SMART_DIFF_ROLE_ORDER.map((r) => [r, []]));
  for (const f of files) {
    byRole.get(classifyFile(f.path))?.push({
      path: f.path,
      pseudocode_summary: null,
      additions: f.additions,
      deletions: f.deletions,
      finding_lines: [...(linesByFile.get(f.path) ?? [])].sort((a, b) => a - b),
    });
  }

  return {
    groups: SMART_DIFF_ROLE_ORDER.map((role) => ({ role, files: byRole.get(role) ?? [] })),
    split_suggestion: {
      too_big: false,
      total_lines: files.reduce((n, f) => n + f.additions + f.deletions, 0),
      proposed_splits: [],
    },
  };
}
