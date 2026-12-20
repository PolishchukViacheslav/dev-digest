// Covers:
// - a finding matching a learned dismissal (same spot and similar substance) is dropped and listed with the memory id (MAR-AC29)
// - a finding on the same spot with different substance is kept
// - a finding on another file or non-overlapping lines is kept
// - the first matching anchor is the one named
// - the input array is not mutated
import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { suppress, type DismissalAnchor } from '../src/modules/reviews/domain/suppression.js';

const finding = (over: Partial<Finding>): Finding => ({
  id: 'f',
  severity: 'WARNING',
  category: 'bug',
  title: 'Missing null check on user input',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 12,
  rationale: 'r',
  confidence: 0.8,
  kind: 'finding',
  ...over,
});

const anchor = (over: Partial<DismissalAnchor> = {}): DismissalAnchor => ({
  memory_id: 'mem-1',
  file: 'src/a.ts',
  start_line: 11,
  end_line: 11,
  title: 'Missing null check on user input',
  category: 'bug',
  ...over,
});

describe('suppress', () => {
  it('drops a finding that matches a learned dismissal and names the memory entry', () => {
    const input = [finding({ id: 'hit' }), finding({ id: 'other', file: 'src/b.ts', title: 'Unrelated naming' })];
    const snapshot = JSON.stringify(input);
    const { kept, suppressed } = suppress(input, [anchor()]);
    // contract: the matching finding is not stored and is reported with its anchor's memory id
    expect(kept.map((f) => f.id)).toEqual(['other']);
    expect(suppressed).toEqual([
      { title: 'Missing null check on user input', file: 'src/a.ts', start_line: 10, memory_id: 'mem-1' },
    ]);
    // contract: the input is never mutated
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('keeps a finding when the spot or the substance differs', () => {
    const sameSpotDifferentThing = finding({ id: 'x', category: 'perf', title: 'Slow regex backtracking loop' });
    const sameThingElsewhere = finding({ id: 'y', start_line: 200, end_line: 201 });
    const { kept, suppressed } = suppress(
      [sameSpotDifferentThing, sameThingElsewhere],
      [anchor({ category: 'security', title: 'Hardcoded credential value' })],
    );
    // contract: both spot AND substance must match; neither does here
    expect(kept).toHaveLength(2);
    expect(suppressed).toEqual([]);
  });

  it('names the first matching anchor', () => {
    const { suppressed } = suppress([finding({})], [anchor({ memory_id: 'first' }), anchor({ memory_id: 'second' })]);
    // contract: anchors are tried in the given order
    expect(suppressed.map((s) => s.memory_id)).toEqual(['first']);
  });
});
