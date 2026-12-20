// Covers:
// - duplicates (same decision, same finding or similar content) become one merge proposal with provenance (MAR-AC33)
// - duplicate grouping is transitive
// - opposite decisions on the same finding become a conflict proposal (archive one side)
// - an entry unused for over 60 days is proposed as stale; an entry already in another proposal is not
// - the dry-run report is deterministic and does not mutate its input
// - a merge keeps the most confident entry's content, the union of sources and the widest scope
import { describe, it, expect } from 'vitest';
import type { MemoryEntry, MemorySource } from '@devdigest/shared';
import { buildCuratorReport, mergeEntries } from '../src/modules/memory/domain/curator.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');

const src = (over: Partial<MemorySource> = {}): MemorySource => ({
  context: 'ctx',
  decision: 'dismissed',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 12,
  title: 'Missing null check on user input',
  category: 'bug',
  ...over,
});

const entry = (id: string, over: Partial<MemoryEntry> = {}): MemoryEntry =>
  ({
    id,
    content: `content ${id} about ${id}`,
    scope: 'repo',
    kind: 'learning',
    confidence: 0.8,
    sources: [src()],
    repo_id: 'repo-1',
    repo_full_name: 'acme/api',
    state: 'active',
    created_at: '2026-12-15T00:00:00.000Z',
    updated_at: '2026-12-15T00:00:00.000Z',
    last_used_at: '2026-12-18T00:00:00.000Z',
    history: [],
    ...over,
  }) as MemoryEntry;

describe('buildCuratorReport', () => {
  it('proposes a merge for duplicates and carries the provenance of every entry', () => {
    const a = entry('a', { sources: [src({ finding_id: 'f1' })] });
    const b = entry('b', { sources: [src({ finding_id: 'f2' })], confidence: 0.95 });
    const report = buildCuratorReport([b, a], NOW);
    // contract: one duplicate proposal over both entries, merging into the more confident one
    expect(report.scanned).toBe(2);
    expect(report.proposals).toHaveLength(1);
    expect(report.proposals[0]).toMatchObject({ reason: 'duplicate', action: 'merge', entry_ids: ['a', 'b'] });
    expect(report.proposals[0]!.sources).toHaveLength(2);
    expect(report.merges).toMatchObject([{ kept_id: 'b', merged_ids: ['a'], content: 'content b about b' }]);
  });

  it('groups duplicates transitively', () => {
    // a~b share a spot (lines 10-12 / 12-14), b~c share a spot (12-14 / 14-16); a and c do not overlap
    const a = entry('a', { sources: [src({ start_line: 10, end_line: 12 })] });
    const b = entry('b', { sources: [src({ start_line: 12, end_line: 14 })] });
    const c = entry('c', { sources: [src({ start_line: 14, end_line: 16 })] });
    const report = buildCuratorReport([a, b, c], NOW);
    // contract: A~B and B~C yield ONE proposal with all three entries
    expect(report.proposals).toHaveLength(1);
    expect(report.proposals[0]!.entry_ids).toEqual(['a', 'b', 'c']);
  });

  it('proposes archiving one side when the same finding has opposite decisions', () => {
    const dismissed = entry('d', { sources: [src({ decision: 'dismissed' })] });
    const accepted = entry('e', { sources: [src({ decision: 'accepted' })] });
    const report = buildCuratorReport([dismissed, accepted], NOW);
    // contract: a conflict is reported, never a merge
    expect(report.proposals).toHaveLength(1);
    expect(report.proposals[0]).toMatchObject({ reason: 'conflict', action: 'archive', entry_ids: ['d', 'e'] });
    expect(report.proposals[0]!.sources).toHaveLength(2);
    expect(report.merges).toEqual([]);
  });

  it('proposes stale entries unused for over 60 days, but not entries already in another proposal', () => {
    const old = '2026-09-01T00:00:00.000Z';
    const stale = entry('s', {
      content: 'zebra quartz unrelated',
      sources: [src({ file: 'src/z.ts', title: 'Zebra quartz oddity', category: 'style' })],
      last_used_at: old,
      created_at: old,
    });
    const dupA = entry('p', { last_used_at: old, created_at: old });
    const dupB = entry('q', { last_used_at: old, created_at: old });
    const fresh = entry('r', {
      content: 'mango pineapple notes',
      sources: [src({ file: 'src/m.ts', title: 'Mango pineapple remark', category: 'perf' })],
    });
    const report = buildCuratorReport([stale, dupA, dupB, fresh], NOW);
    // contract: stale one is archived-proposed; the old duplicates only appear in the merge proposal
    const byReason = (r: string) => report.proposals.filter((p) => p.reason === r);
    expect(byReason('stale').map((p) => p.entry_ids)).toEqual([['s']]);
    expect(byReason('duplicate').map((p) => p.entry_ids)).toEqual([['p', 'q']]);
    expect(report.proposals.some((p) => p.entry_ids.includes('r'))).toBe(false);
  });

  it('is deterministic and does not mutate its input', () => {
    const input = [entry('b'), entry('a'), entry('c', { sources: [src({ file: 'src/other.ts', title: 'Other thing', category: 'perf' })], content: 'zzz yyy' })];
    const before = JSON.stringify(input);
    const first = buildCuratorReport(input, NOW);
    const second = buildCuratorReport([...input].reverse(), NOW);
    // contract: same proposals whatever the input order
    expect(second).toEqual(first);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('mergeEntries', () => {
  it('keeps the most confident content, unions sources and widens the scope', () => {
    const narrow = entry('n', { confidence: 0.95, content: 'best content', sources: [src({ finding_id: 'f1' })] });
    const wide = entry('w', { scope: 'team', repo_id: null, confidence: 0.6, sources: [src({ finding_id: 'f2' })] });
    const merged = mergeEntries([narrow, wide]);
    // contract: content from the most confident entry, nothing the originals covered is lost
    expect(merged).toMatchObject({ kept_id: 'n', content: 'best content', scope: 'team', repo_id: null, confidence: 0.95 });
    expect(merged.sources).toHaveLength(2);
  });
});
