/** Changed new-side line ranges kept per file: the first N in diff order (prompt and focus validation share it). */
export const MAX_RANGES_PER_FILE = 15;

/** Inclusive new-side line range. */
export interface LineRange {
  start: number;
  end: number;
}

/**
 * New-side ranges from the `@@ -a,b +c,d @@` hunk headers of a unified patch, in diff order.
 * Only headers are read, never hunk bodies. A header with count 0 (pure deletion) is skipped.
 */
export function changedRanges(patch: string | null | undefined): LineRange[] {
  if (!patch) return [];
  const out: LineRange[] = [];
  for (const m of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || count < 1) continue;
    out.push({ start, end: start + count - 1 });
  }
  return out;
}

/**
 * THE range set of a file: the first MAX_RANGES_PER_FILE ranges in diff order. The prompt
 * section and focus-line validation must both use this, so a line the model never saw
 * is never accepted.
 */
export function cappedRanges(patch: string | null | undefined): LineRange[] {
  return changedRanges(patch).slice(0, MAX_RANGES_PER_FILE);
}
