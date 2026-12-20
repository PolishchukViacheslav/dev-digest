/**
 * The one deterministic "same finding" rule, shared by cross-agent grouping (MAR-AC16) and the
 * memory curator. Pure; no model call. Suppression of learned dismissals (MAR-AC29) builds a
 * STRICTER predicate from `sameSpot` + `titleJaccard` (reviews/domain/suppression.ts): it must not
 * weaken or reuse `similarSubstance`, whose "same category alone" is fine for grouping but would
 * hide unrelated findings.
 *
 * Two findings are the same finding when they sit on the same spot (same file, overlapping
 * line ranges) AND have similar substance (same category, or titles that share enough words).
 * Grouping built on this rule is transitive: the caller merges A~B and B~C into one group.
 */

/** The fields the rule reads; `FindingRecord`, `Finding` and memory provenance all fit. */
export interface FindingSpot {
  file: string;
  start_line: number;
  /** Missing or smaller than start_line → treated as a single line. */
  end_line?: number | null;
}

export interface FindingSubstance extends FindingSpot {
  category?: string | null;
  title: string;
}

/**
 * DEC13: titles are similar when the Jaccard index of their normalised word sets is at
 * least this value (30 % shared words). Fixed and documented; do not make it configurable.
 */
export const SUBSTANCE_JACCARD = 0.3;

/** Words shorter than this are dropped as noise ("a", "of", "in"). */
export const MIN_TITLE_WORD_LENGTH = 3;

/** Words dropped from titles because they carry no substance. Fixed, lower-case. */
export const TITLE_STOPWORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'for', 'with', 'not', 'this', 'that', 'from', 'are', 'was', 'can', 'may', 'has', 'have', 'its',
]);

const lastLine = (f: FindingSpot): number =>
  f.end_line != null && f.end_line >= f.start_line ? f.end_line : f.start_line;

/** Same file and an inclusive overlap of `start_line..end_line` (touching ends overlap). */
export function sameSpot(a: FindingSpot, b: FindingSpot): boolean {
  if (a.file !== b.file) return false;
  return a.start_line <= lastLine(b) && b.start_line <= lastLine(a);
}

/** Normalised title words: lower-cased, split on non-alphanumerics, short words and stopwords removed. */
export function titleWords(title: string): Set<string> {
  const words = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= MIN_TITLE_WORD_LENGTH && !TITLE_STOPWORDS.has(w));
  return new Set(words);
}

/** Jaccard index of two titles' word sets, 0..1. Two titles with no words share nothing (0). */
export function titleJaccard(a: string, b: string): number {
  const wa = titleWords(a);
  const wb = titleWords(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / (wa.size + wb.size - shared);
}

/** Same category, or titles with Jaccard >= SUBSTANCE_JACCARD (DEC13). */
export function similarSubstance(a: FindingSubstance, b: FindingSubstance): boolean {
  if (a.category && b.category && a.category === b.category) return true;
  return titleJaccard(a.title, b.title) >= SUBSTANCE_JACCARD;
}
