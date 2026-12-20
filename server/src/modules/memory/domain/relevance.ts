import type { MemoryEntry, UnifiedDiff } from '@devdigest/shared';
import { MAX_DIFF_SCAN_CHARS, MAX_PULLED_ENTRIES, MAX_PULLED_TOKENS, MIN_SHARED_TERMS } from '../constants.js';
import { scopeCoversRepo } from './policy.js';
import { extractTerms } from './terms.js';

/** What the diff offers to match memory against: the changed paths and a term set. */
export interface DiffSignals {
  paths: Set<string>;
  terms: Set<string>;
}

/** Added, removed and context lines of the raw diff, without the file headers; `@@` keeps the function context. */
function hunkText(raw: string): string {
  const out: string[] = [];
  for (const line of raw.slice(0, MAX_DIFF_SCAN_CHARS).split('\n')) {
    if (line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      continue;
    }
    if (line.startsWith('@@')) {
      out.push(line.slice(line.indexOf('@@', 2) + 2));
      continue;
    }
    out.push(line.slice(1));
  }
  return out.join('\n');
}

/** Changed paths plus a term set built from the paths and the hunk text. */
export function diffSignals(diff: UnifiedDiff): DiffSignals {
  const paths = new Set(diff.files.map((f) => f.path));
  const terms = extractTerms([...paths].join('\n'));
  for (const term of extractTerms(hunkText(diff.raw))) terms.add(term);
  return { paths, terms };
}

/** The text of an entry that is matched against the diff: its content and what it was learned from. */
export function entryTerms(entry: Pick<MemoryEntry, 'content' | 'sources'>): Set<string> {
  const parts = [entry.content];
  for (const s of entry.sources) {
    if (s.title) parts.push(s.title);
    if (s.file) parts.push(s.file);
  }
  return extractTerms(parts.join('\n'));
}

const isAnchored = (entry: Pick<MemoryEntry, 'sources'>, signals: DiffSignals): boolean =>
  entry.sources.some((s) => !!s.file && signals.paths.has(s.file));

const sharedTerms = (entry: Pick<MemoryEntry, 'content' | 'sources'>, signals: DiffSignals): number => {
  let n = 0;
  for (const term of entryTerms(entry)) if (signals.terms.has(term)) n += 1;
  return n;
};

const usedAt = (entry: Pick<MemoryEntry, 'last_used_at'>): number =>
  entry.last_used_at ? Date.parse(entry.last_used_at) || 0 : 0;

/**
 * MAR-AC27 / DEC16: the active entries whose scope covers the repository and that relate to the diff
 * (anchored to a changed file, or sharing at least MIN_SHARED_TERMS terms), ranked by anchor match,
 * then confidence, then recency of use, as the longest prefix within MAX_PULLED_ENTRIES entries and
 * MAX_PULLED_TOKENS estimated tokens of content.
 */
export function selectRelevant(
  entries: MemoryEntry[],
  repoId: string,
  signals: DiffSignals,
  estimateTokens: (text: string) => number,
): MemoryEntry[] {
  const ranked = entries
    .filter((e) => e.state === 'active' && scopeCoversRepo(e, repoId))
    .map((entry) => ({ entry, anchored: isAnchored(entry, signals) }))
    .filter(({ entry, anchored }) => anchored || sharedTerms(entry, signals) >= MIN_SHARED_TERMS)
    .sort(
      (a, b) =>
        Number(b.anchored) - Number(a.anchored) ||
        b.entry.confidence - a.entry.confidence ||
        usedAt(b.entry) - usedAt(a.entry) ||
        a.entry.id.localeCompare(b.entry.id),
    );

  const picked: MemoryEntry[] = [];
  let tokens = 0;
  for (const { entry } of ranked) {
    if (picked.length >= MAX_PULLED_ENTRIES) break;
    const cost = estimateTokens(entry.content);
    if (tokens + cost > MAX_PULLED_TOKENS) break;
    tokens += cost;
    picked.push(entry);
  }
  return picked;
}
