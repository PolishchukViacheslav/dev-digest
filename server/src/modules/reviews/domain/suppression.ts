import type { Finding, Severity } from '@devdigest/shared';
import { SUBSTANCE_JACCARD, sameSpot, titleJaccard } from '../../_shared/finding-similarity.js';

/**
 * Suppression of learned dismissals (MAR-AC29, DEC3). Pure: no I/O, no model call.
 *
 * A learned dismissal hides only "the same finding again". This is deliberately STRICTER than the
 * cross-agent grouping rule (MAR-AC16: same spot AND same category OR similar title), because a
 * suppressed finding is never stored: a too-broad match would silently hide a real issue. A finding
 * is suppressed by an anchor only when ALL hold:
 * - the anchor spans at most MAX_SUPPRESSION_ANCHOR_LINES lines (a wide anchor still reaches the
 *   prompt as memory, it just never suppresses);
 * - same file and overlapping lines;
 * - same category AND title Jaccard >= SUBSTANCE_JACCARD;
 * - the finding is not more severe than the dismissed one; when the dismissed severity is unknown
 *   (entries learned before it was recorded), a CRITICAL is never suppressed.
 */

/** An anchor wider than this many lines never suppresses (a decoy `1–99999` would hide a whole file). */
export const MAX_SUPPRESSION_ANCHOR_LINES = 40;

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

/** A learned dismissal as the anchor that suppresses the same finding in a later run. */
export interface DismissalAnchor {
  memory_id: string;
  file: string;
  start_line: number;
  end_line: number;
  title: string;
  category: string | null;
  /** Severity of the dismissed finding; null when unknown (learned before it was recorded). */
  severity: Severity | null;
}

/** What the trace lists for a finding that was not stored. */
export interface SuppressedFinding {
  title: string;
  severity: Severity;
  file: string;
  start_line: number;
  memory_id: string;
}

/** Inclusive line count of the anchor; an end before the start counts as one line. */
const anchorLines = (a: DismissalAnchor): number => Math.max(a.end_line, a.start_line) - a.start_line + 1;

/** The finding is no more severe than the dismissed one; unknown dismissed severity never covers a CRITICAL. */
function notMoreSevere(finding: Severity, dismissed: Severity | null | undefined): boolean {
  if (dismissed == null) return finding !== 'CRITICAL';
  return SEVERITY_RANK[finding] <= SEVERITY_RANK[dismissed];
}

/** Whether `finding` is the dismissed finding of `anchor` again (all rules above). */
export function repeatsDismissal(finding: Finding, anchor: DismissalAnchor): boolean {
  return (
    anchorLines(anchor) <= MAX_SUPPRESSION_ANCHOR_LINES &&
    sameSpot(finding, anchor) &&
    anchor.category != null &&
    finding.category === anchor.category &&
    titleJaccard(finding.title, anchor.title) >= SUBSTANCE_JACCARD &&
    notMoreSevere(finding.severity, anchor.severity)
  );
}

/**
 * Split `findings` into the ones to store and the ones suppressed by an anchor. The first
 * matching anchor (in the given order) is the one named. The input is never mutated.
 */
export function suppress(
  findings: readonly Finding[],
  anchors: readonly DismissalAnchor[],
): { kept: Finding[]; suppressed: SuppressedFinding[] } {
  const kept: Finding[] = [];
  const suppressed: SuppressedFinding[] = [];
  for (const f of findings) {
    const hit = anchors.find((a) => repeatsDismissal(f, a));
    if (hit) {
      suppressed.push({
        title: f.title,
        severity: f.severity,
        file: f.file,
        start_line: f.start_line,
        memory_id: hit.memory_id,
      });
    } else {
      kept.push(f);
    }
  }
  return { kept, suppressed };
}
