import type { MemoryEntry } from '@devdigest/shared';

/** Lower-cased alphanumeric words of a query. */
export function queryTerms(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
}

const haystack = (entry: Pick<MemoryEntry, 'content' | 'sources'>): string =>
  [entry.content, ...entry.sources.map((s) => s.title ?? '')].join('\n').toLowerCase();

/**
 * Keyword score: the share of query terms found (as substrings) in the content and the
 * source titles. 0 means the entry does not match; membership is `score > 0` (DEC2).
 */
export function keywordScore(entry: Pick<MemoryEntry, 'content' | 'sources'>, terms: string[]): number {
  if (terms.length === 0) return 1;
  const text = haystack(entry);
  let hits = 0;
  for (const term of terms) if (text.includes(term)) hits += 1;
  return hits / terms.length;
}

/** Cosine similarity of two vectors; 0 when either has no length or the sizes differ. */
export function cosine(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** Indexes of `vectors` ordered by cosine similarity to `query`, best first; ties keep input order. */
export function rankByCosine(query: number[], vectors: number[][]): number[] {
  return vectors
    .map((v, index) => ({ index, score: cosine(query, v) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.index);
}
