// Covers:
// - a finding matching a learned dismissal (same spot, same category, similar title) is dropped and listed with the memory id (MAR-AC29)
// - a finding on the same spot with different substance is kept
// - a finding on another file or non-overlapping lines is kept
// - the first matching anchor is the one named
// - the input array is not mutated
// - suppression only hides "the same finding again": same category AND similar title are both required
// - a finding more severe than the dismissed one is never suppressed; with an unknown dismissed severity a CRITICAL is never suppressed
// - an anchor wider than MAX_SUPPRESSION_ANCHOR_LINES suppresses nothing
// - the trace entry records the suppressed finding's title and severity
import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import {
  MAX_SUPPRESSION_ANCHOR_LINES,
  suppress,
  type DismissalAnchor,
} from '../src/modules/reviews/domain/suppression.js';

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
  severity: 'WARNING',
  ...over,
});

describe('suppress', () => {
  it('drops a finding that matches a learned dismissal and names the memory entry', () => {
    const input = [finding({ id: 'hit' }), finding({ id: 'other', file: 'src/b.ts', title: 'Unrelated naming' })];
    const snapshot = JSON.stringify(input);
    const { kept, suppressed } = suppress(input, [anchor()]);
    // contract: the matching finding is not stored and is reported with its title, severity and anchor's memory id
    expect(kept.map((f) => f.id)).toEqual(['other']);
    expect(suppressed).toEqual([
      { title: 'Missing null check on user input', severity: 'WARNING', file: 'src/a.ts', start_line: 10, memory_id: 'mem-1' },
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

  it('requires both the same category and a similar title', () => {
    const sameCategoryNewIssue = finding({ id: 'cat-only', title: 'Unbounded retry loop on failure' });
    const similarTitleOtherCategory = finding({ id: 'title-only', category: 'security' });
    const { kept, suppressed } = suppress([sameCategoryNewIssue, similarTitleOtherCategory], [anchor()]);
    // contract: a different issue of the same category, or the same words in another category, is a new finding
    expect(kept.map((f) => f.id)).toEqual(['cat-only', 'title-only']);
    expect(suppressed).toEqual([]);
  });

  it('never hides a finding more severe than the dismissed one', () => {
    const dismissedSuggestion = anchor({ start_line: 40, end_line: 60, severity: 'SUGGESTION' });
    const laterCritical = finding({ id: 'crit', severity: 'CRITICAL', start_line: 45, end_line: 45 });
    const { kept, suppressed } = suppress([laterCritical], [dismissedSuggestion]);
    // contract: dismissing a SUGGESTION at 40–60 does not hide a CRITICAL at 45
    expect(kept.map((f) => f.id)).toEqual(['crit']);
    expect(suppressed).toEqual([]);
  });

  it('hides an equal or less severe repeat of the dismissed finding', () => {
    const dismissedCritical = anchor({ start_line: 40, end_line: 60, severity: 'CRITICAL' });
    const repeats = [
      finding({ id: 'same', severity: 'CRITICAL', start_line: 45, end_line: 45 }),
      finding({ id: 'milder', severity: 'SUGGESTION', start_line: 50, end_line: 52 }),
    ];
    const { kept, suppressed } = suppress(repeats, [dismissedCritical]);
    // contract: the genuine repeat (same spot, category and title, not more severe) is still suppressed
    expect(kept).toEqual([]);
    expect(suppressed.map((s) => [s.memory_id, s.severity])).toEqual([
      ['mem-1', 'CRITICAL'],
      ['mem-1', 'SUGGESTION'],
    ]);
  });

  it('never hides a CRITICAL when the dismissed severity is unknown', () => {
    const unknownSeverity = anchor({ severity: null });
    const { kept, suppressed } = suppress(
      [finding({ id: 'crit', severity: 'CRITICAL' }), finding({ id: 'warn', severity: 'WARNING' })],
      [unknownSeverity],
    );
    // contract: an entry learned before severity was recorded never suppresses a CRITICAL, but still suppresses a WARNING
    expect(kept.map((f) => f.id)).toEqual(['crit']);
    expect(suppressed.map((s) => s.severity)).toEqual(['WARNING']);
  });

  it('ignores an anchor wider than the line-span cap', () => {
    const decoy = anchor({ start_line: 1, end_line: 99_999, severity: 'CRITICAL' });
    const atCap = anchor({ memory_id: 'mem-cap', start_line: 1, end_line: MAX_SUPPRESSION_ANCHOR_LINES, severity: 'CRITICAL' });
    const overCap = anchor({ memory_id: 'mem-over', start_line: 1, end_line: MAX_SUPPRESSION_ANCHOR_LINES + 1, severity: 'CRITICAL' });

    const decoyResult = suppress([finding({ id: 'a', start_line: 500, end_line: 500 }), finding({ id: 'b' })], [decoy]);
    // contract: a decoy anchor covering the whole file suppresses nothing
    expect(decoyResult.kept.map((f) => f.id)).toEqual(['a', 'b']);
    expect(decoyResult.suppressed).toEqual([]);

    const capResult = suppress([finding({ id: 'c' })], [overCap, atCap]);
    // contract: an anchor of exactly the cap still suppresses; one line more is ignored
    expect(capResult.suppressed.map((s) => s.memory_id)).toEqual(['mem-cap']);
  });
});
