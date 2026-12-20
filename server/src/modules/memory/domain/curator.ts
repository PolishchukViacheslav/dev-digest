import type {
  CuratorMerge,
  CuratorProposal,
  MemoryEntry,
  MemoryScope,
  MemorySource,
} from '@devdigest/shared';
import { similarSubstance, sameSpot, titleJaccard } from '../../_shared/finding-similarity.js';
import { DUPLICATE_CONTENT_JACCARD } from '../constants.js';
import { isStale, sameScope, scopesOverlap } from './policy.js';

export type Decision = 'accepted' | 'dismissed';

/** The team decision an entry was learned from; null for entries not learned from a finding. */
export function entryDecision(entry: Pick<MemoryEntry, 'sources'>): Decision | null {
  return entry.sources.find((s) => s.decision)?.decision ?? null;
}

/** A source that can be compared as a finding: it kept its spot and title. */
type SpotSource = MemorySource & { file: string; start_line: number; title: string };

const spotSources = (entry: Pick<MemoryEntry, 'sources'>): SpotSource[] =>
  entry.sources.filter((s): s is SpotSource => !!s.file && s.start_line != null && !!s.title);

/** Whether any source of `a` and any source of `b` are the same finding (same spot and similar substance, DEC13). */
export function sameFinding(a: Pick<MemoryEntry, 'sources'>, b: Pick<MemoryEntry, 'sources'>): boolean {
  const bs = spotSources(b);
  return spotSources(a).some((sa) => bs.some((sb) => sameSpot(sa, sb) && similarSubstance(sa, sb)));
}

const sortedIds = (entries: Pick<MemoryEntry, 'id'>[]): string[] => entries.map((e) => e.id).sort();

/** Deterministic proposal id: `<reason>:<sorted entry ids>`. */
export const proposalId = (reason: CuratorProposal['reason'], ids: string[]): string =>
  `${reason}:${[...ids].sort().join(',')}`;

/** Union of the sources of the entries, in order, without exact repeats. */
export function unionSources(entries: Pick<MemoryEntry, 'sources'>[]): MemorySource[] {
  const seen = new Set<string>();
  const out: MemorySource[] = [];
  for (const e of entries) {
    for (const s of e.sources) {
      const key = JSON.stringify(s);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

/** Most confident first; the newest (`created_at`) wins ties; id keeps it deterministic. */
const byConfidenceThenNewest = (a: MemoryEntry, b: MemoryEntry): number =>
  b.confidence - a.confidence ||
  Date.parse(b.created_at) - Date.parse(a.created_at) ||
  a.id.localeCompare(b.id);

/** The entry that a merge of `entries` keeps the content of. */
export const mergeBase = (entries: MemoryEntry[]): MemoryEntry => {
  const [first] = [...entries].sort(byConfidenceThenNewest);
  if (!first) throw new Error('mergeBase needs at least one entry');
  return first;
};

export interface MergedEntry {
  kept_id: string;
  content: string;
  kind: MemoryEntry['kind'];
  scope: MemoryScope;
  repo_id: string | null;
  confidence: number;
  sources: MemorySource[];
}

/**
 * The entry a merge produces: the content, kind and confidence of the most confident entry
 * (newest on ties), the union of all sources, and the group's one scope. Entries of different
 * scopes (or repositories) are never merged — that would widen a repo entry to every repository
 * without the confirmation of MAR-AC26 — so a mixed group is a programming error and throws.
 */
export function mergeEntries(entries: MemoryEntry[]): MergedEntry {
  const base = mergeBase(entries);
  if (entries.some((e) => !sameScope(e, base))) {
    throw new Error('mergeEntries: entries of different scopes are never merged');
  }
  return {
    kept_id: base.id,
    content: base.content,
    kind: base.kind,
    scope: base.scope,
    repo_id: base.repo_id,
    confidence: Math.max(...entries.map((e) => e.confidence)),
    sources: unionSources(entries),
  };
}

export interface CuratorReport {
  scanned: number;
  proposals: CuratorProposal[];
  merges: CuratorMerge[];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * MAR-AC33 / DEC15: the dry-run report over the ACTIVE entries. Pure; nothing is applied.
 * - duplicate (→ merge): the SAME scope (and repository for `repo`), same decision, and the same finding
 *   or content Jaccard >= 0.6; transitive groups become one proposal. A global/team entry never absorbs
 *   a repo entry (MAR-AC26: widening needs an explicit confirmation).
 * - conflict (→ archive one side): overlapping scope, same finding, opposite decisions.
 * - stale (→ archive): unused for over 60 days; skipped for entries already in a duplicate or conflict proposal.
 * Every proposal carries the provenance of every entry involved.
 */
export function buildCuratorReport(activeEntries: MemoryEntry[], now: Date): CuratorReport {
  const entries = [...activeEntries].sort((a, b) => a.id.localeCompare(b.id));

  // ---- duplicates: union-find over pairs
  const parent = new Map(entries.map((e) => [e.id, e.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    return root;
  };
  const pairSimilarity = new Map<string, number>();
  const conflicts: [MemoryEntry, MemoryEntry][] = [];

  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = entries[i];
      const b = entries[j];
      if (!a || !b || !scopesOverlap(a, b)) continue;
      const da = entryDecision(a);
      const db = entryDecision(b);
      const sameFound = sameFinding(a, b);
      if (da !== null && db !== null && da !== db) {
        if (sameFound) conflicts.push([a, b]);
        continue;
      }
      if (da !== db || !sameScope(a, b)) continue;
      const jaccard = titleJaccard(a.content, b.content);
      if (sameFound || jaccard >= DUPLICATE_CONTENT_JACCARD) {
        parent.set(find(a.id), find(b.id));
        pairSimilarity.set(`${a.id}|${b.id}`, sameFound ? 1 : jaccard);
      }
    }
  }

  const groups = new Map<string, MemoryEntry[]>();
  for (const e of entries) {
    const root = find(e.id);
    groups.set(root, [...(groups.get(root) ?? []), e]);
  }

  const proposals: CuratorProposal[] = [];
  const merges: CuratorMerge[] = [];
  const involved = new Set<string>();

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ids = sortedIds(group);
    const merged = mergeEntries(group);
    let similarity = 0;
    for (const [key, value] of pairSimilarity) {
      const [x, y] = key.split('|');
      if (x && y && ids.includes(x) && ids.includes(y)) similarity = Math.max(similarity, value);
    }
    proposals.push({
      id: proposalId('duplicate', ids),
      reason: 'duplicate',
      action: 'merge',
      entry_ids: ids,
      merged_content: merged.content,
      similarity: round2(similarity),
      sources: unionSources(group),
    });
    merges.push({
      kept_id: merged.kept_id,
      merged_ids: ids.filter((id) => id !== merged.kept_id),
      content: merged.content,
      similarity: round2(similarity),
    });
    for (const id of ids) involved.add(id);
  }

  for (const [a, b] of conflicts) {
    const ids = sortedIds([a, b]);
    proposals.push({
      id: proposalId('conflict', ids),
      reason: 'conflict',
      action: 'archive',
      entry_ids: ids,
      sources: unionSources([a, b]),
    });
    involved.add(a.id);
    involved.add(b.id);
  }

  for (const e of entries) {
    if (involved.has(e.id) || !isStale(e, now)) continue;
    proposals.push({
      id: proposalId('stale', [e.id]),
      reason: 'stale',
      action: 'archive',
      entry_ids: [e.id],
      sources: unionSources([e]),
    });
  }

  return { scanned: entries.length, proposals, merges };
}
