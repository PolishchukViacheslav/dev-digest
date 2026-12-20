import type { Finding } from '@devdigest/shared';
import { sameSpot, similarSubstance } from '../../_shared/finding-similarity.js';

/**
 * Suppression of learned dismissals (MAR-AC29). Pure: no I/O, no model call.
 *
 * A finding is suppressed when it hits a dismissal anchor (a memory entry learned from a
 * dismissed finding) by the same rule that groups findings across agents: same spot AND
 * similar substance.
 */

/** A learned dismissal as the anchor that suppresses the same finding in a later run. */
export interface DismissalAnchor {
  memory_id: string;
  file: string;
  start_line: number;
  end_line: number;
  title: string;
  category: string | null;
}

/** What the trace lists for a finding that was not stored. */
export interface SuppressedFinding {
  title: string;
  file: string;
  start_line: number;
  memory_id: string;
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
    const hit = anchors.find((a) => sameSpot(f, a) && similarSubstance(f, a));
    if (hit) {
      suppressed.push({ title: f.title, file: f.file, start_line: f.start_line, memory_id: hit.memory_id });
    } else {
      kept.push(f);
    }
  }
  return { kept, suppressed };
}
