// Covers:
// - a finding whose range intersects a hunk's new-side lines is kept; one that misses every hunk is dropped
// - start_line > end_line is treated as the same range (order-insensitive)
// - a hunk without newLineNumbers grounds against its declared range (newStart, newLines; 0 lines → one line)
// - the gate never walks a model-supplied range line by line: a huge end_line returns immediately
import { describe, it, expect } from 'vitest';
import type { Finding, UnifiedDiff } from '@devdigest/shared';
import { groundFindings } from '../src/index.js';

/** Generous bound for a check that must not depend on the size of the cited range. */
const IMMEDIATE_MS = 200;

const finding = (over: Partial<Finding>): Finding => ({
  id: 'f',
  severity: 'WARNING',
  category: 'bug',
  title: 't',
  file: 'src/a.ts',
  start_line: 11,
  end_line: 11,
  rationale: 'r',
  confidence: 0.8,
  kind: 'finding',
  ...over,
});

// src/a.ts: new-side lines 10–13 and 40–41; src/b.ts: a hunk with only its declared range (50, 3 lines).
const DIFF = {
  raw: '',
  files: [
    {
      path: 'src/a.ts',
      additions: 3,
      deletions: 0,
      hunks: [
        { file: 'src/a.ts', oldStart: 10, oldLines: 1, newStart: 10, newLines: 4, newLineNumbers: [10, 11, 12, 13] },
        { file: 'src/a.ts', oldStart: 38, oldLines: 1, newStart: 40, newLines: 2, newLineNumbers: [40, 41] },
      ],
    },
    {
      path: 'src/b.ts',
      additions: 0,
      deletions: 0,
      hunks: [
        { file: 'src/b.ts', oldStart: 50, oldLines: 3, newStart: 50, newLines: 3, newLineNumbers: [] },
        { file: 'src/b.ts', oldStart: 90, oldLines: 2, newStart: 90, newLines: 0, newLineNumbers: [] },
      ],
    },
  ],
} as unknown as UnifiedDiff;

const keptIds = (findings: Finding[]) => groundFindings(findings, DIFF).kept.map((f) => f.id);

const elapsedMs = (fn: () => void): number => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

describe('groundFindings', () => {
  it('keeps findings that intersect a hunk and drops the ones that miss', () => {
    const ids = keptIds([
      finding({ id: 'inside', start_line: 12, end_line: 12 }),
      finding({ id: 'overlaps-start', start_line: 5, end_line: 10 }),
      finding({ id: 'spans-gap', start_line: 20, end_line: 40 }),
      finding({ id: 'reversed', start_line: 41, end_line: 30 }),
      finding({ id: 'in-gap', start_line: 14, end_line: 39 }),
      finding({ id: 'after-all', start_line: 42, end_line: 60 }),
      finding({ id: 'before-all', start_line: 1, end_line: 9 }),
    ]);
    // contract: only ranges that touch a new-side diff line survive, whatever the order of start/end
    expect(ids).toEqual(['inside', 'overlaps-start', 'spans-gap', 'reversed']);
  });

  it('grounds a hunk without line numbers against its declared range', () => {
    const ids = keptIds([
      finding({ id: 'declared-first', file: 'src/b.ts', start_line: 50, end_line: 50 }),
      finding({ id: 'declared-last', file: 'src/b.ts', start_line: 52, end_line: 52 }),
      finding({ id: 'past-declared', file: 'src/b.ts', start_line: 53, end_line: 53 }),
      finding({ id: 'zero-line-hunk', file: 'src/b.ts', start_line: 90, end_line: 90 }),
      finding({ id: 'after-zero-line-hunk', file: 'src/b.ts', start_line: 91, end_line: 91 }),
    ]);
    // contract: newStart..newStart+newLines-1 is covered; a 0-line hunk covers its newStart
    expect(ids).toEqual(['declared-first', 'declared-last', 'zero-line-hunk']);
  });

  it('checks a huge model-supplied range in constant time', () => {
    const hostile = [
      finding({ id: 'huge-miss', start_line: 1_000, end_line: 9e15 }),
      finding({ id: 'huge-hit', start_line: 1, end_line: 9e15 }),
      finding({ id: 'huge-negative', start_line: -9e15, end_line: 5 }),
    ];
    let ids: string[] = [];
    const ms = elapsedMs(() => {
      ids = keptIds(hostile);
    });
    // contract: the gate returns immediately, never iterating over the cited range
    expect(ms).toBeLessThan(IMMEDIATE_MS);
    // contract: correctness is unchanged — only the range that reaches a diff line is kept
    expect(ids).toEqual(['huge-hit']);
  });

  it('checks a large miss in constant time (finite, so the old per-line walk can be measured)', () => {
    const ms = elapsedMs(() => {
      groundFindings([finding({ id: 'large-miss', start_line: 1_000, end_line: 300_000_000 })], DIFF);
    });
    // contract: the cost does not grow with end_line − start_line
    expect(ms).toBeLessThan(IMMEDIATE_MS);
  });
});
