import type { Finding, UnifiedDiff } from '@devdigest/shared';

/**
 * Citation grounding — the mandatory mechanical gate for diff-findings.
 *
 * A diff-finding is kept ONLY if its [start_line, end_line] range intersects a
 * real hunk in the unified diff for the same file. Findings that fail are
 * dropped (the model "hallucinated" a location).
 *
 * EXCEPTION: findings from full-file scanners (hooks / blast / onboarding) are
 * not tied to a diff hunk — they ground against the file existing in the diff
 * (or are exempted entirely). We treat `kind` in {secret_leak, lethal_trifecta,
 * phantom, hook} as full-file: they only require the file to be present.
 */

const FULL_FILE_KINDS = new Set(['secret_leak', 'lethal_trifecta', 'phantom', 'hook']);

export interface GroundingResult {
  kept: Finding[];
  dropped: { finding: Finding; reason: string }[];
}

/** Build a quick lookup of file → set of new-side line numbers covered by hunks. */
export function buildLineIndex(diff: UnifiedDiff): Map<string, Set<number>> {
  const idx = new Map<string, Set<number>>();
  for (const f of diff.files) {
    const set = new Set<number>();
    for (const h of f.hunks) {
      if (h.newLineNumbers && h.newLineNumbers.length > 0) {
        for (const n of h.newLineNumbers) set.add(n);
      } else {
        // fall back to the hunk's declared new range
        for (let n = h.newStart; n < h.newStart + Math.max(h.newLines, 1); n++) set.add(n);
      }
    }
    idx.set(f.path, set);
  }
  return idx;
}

/** An inclusive range of new-side line numbers. */
interface LineRange {
  lo: number;
  hi: number;
}

/** Sort by start and merge overlapping or adjacent ranges. */
function mergeRanges(ranges: LineRange[]): LineRange[] {
  const sorted = [...ranges].sort((a, b) => a.lo - b.lo);
  const merged: LineRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.lo <= last.hi + 1) last.hi = Math.max(last.hi, r.hi);
    else merged.push({ ...r });
  }
  return merged;
}

/**
 * File → sorted, merged new-side line ranges covered by its hunks (the same lines as
 * `buildLineIndex`, without expanding a declared range line by line).
 */
function buildLineRanges(diff: UnifiedDiff): Map<string, LineRange[]> {
  const idx = new Map<string, LineRange[]>();
  for (const f of diff.files) {
    const ranges: LineRange[] = [];
    for (const h of f.hunks) {
      if (h.newLineNumbers && h.newLineNumbers.length > 0) {
        for (const n of h.newLineNumbers) ranges.push({ lo: n, hi: n });
      } else {
        // fall back to the hunk's declared new range
        ranges.push({ lo: h.newStart, hi: h.newStart + Math.max(h.newLines, 1) - 1 });
      }
    }
    idx.set(f.path, mergeRanges(ranges));
  }
  return idx;
}

/**
 * Whether [start, end] (either order) touches a covered line. Binary search over the merged
 * ranges: the cost never depends on the size of the cited range, which comes from the model
 * (an `end_line` of 9e15 must not become a 9e15-step loop).
 */
function rangeIntersects(ranges: LineRange[], start: number, end: number): boolean {
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  // first range whose end reaches lo
  let left = 0;
  let right = ranges.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if ((ranges[mid]?.hi ?? Number.POSITIVE_INFINITY) < lo) left = mid + 1;
    else right = mid;
  }
  const candidate = ranges[left];
  return candidate !== undefined && candidate.lo <= hi;
}

/**
 * Apply the grounding gate to a set of findings against a unified diff.
 * Returns the kept findings and the dropped ones with reasons (for the trace).
 */
export function groundFindings(findings: Finding[], diff: UnifiedDiff): GroundingResult {
  const lineIndex = buildLineRanges(diff);
  const filesInDiff = new Set(diff.files.map((f) => f.path));
  const kept: Finding[] = [];
  const dropped: { finding: Finding; reason: string }[] = [];

  for (const finding of findings) {
    const isFullFile = finding.kind ? FULL_FILE_KINDS.has(finding.kind) : false;

    if (!filesInDiff.has(finding.file)) {
      dropped.push({ finding, reason: `file '${finding.file}' not present in diff` });
      continue;
    }

    if (isFullFile) {
      // full-file scanners only need the file to be in the diff
      kept.push(finding);
      continue;
    }

    const ranges = lineIndex.get(finding.file) ?? [];
    if (rangeIntersects(ranges, finding.start_line, finding.end_line)) {
      kept.push(finding);
    } else {
      dropped.push({
        finding,
        reason: `lines ${finding.start_line}-${finding.end_line} do not intersect any diff hunk in '${finding.file}'`,
      });
    }
  }

  return { kept, dropped };
}

/** Human-readable summary, e.g. "3/3 passed" used in run-trace stats. */
export function groundingSummary(result: GroundingResult): string {
  const total = result.kept.length + result.dropped.length;
  return `${result.kept.length}/${total} passed`;
}
