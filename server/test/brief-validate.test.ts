import { describe, expect, it } from 'vitest';
import type { BlastRadiusResponse } from '@devdigest/shared';
import type { BriefAnswer } from '../src/modules/brief/domain/answer.js';
import { normalisePath, validateAnswer } from '../src/modules/brief/domain/validate.js';

const risk = (file_refs: string[], over: Partial<BriefAnswer['risks'][number]> = {}): BriefAnswer['risks'][number] => ({
  kind: 'security',
  title: 'A risk',
  explanation: 'Because.',
  severity: 'medium',
  file_refs,
  ...over,
});
const answer = (over: Partial<BriefAnswer> = {}): BriefAnswer => ({
  summary: 'It does things.',
  risks: [],
  review_focus: [],
  ...over,
});

const blast = {
  changed_symbols: [{ name: 'f', file: 'src/sym.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'f',
      file: 'src/sym.ts',
      rank: 1,
      callers: [{ name: 'g', file: 'src/caller.ts', line: 42, rank: 1, endpoints: [], crons: [] }],
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
  summary: '',
  counts: { symbols: 1, callers: 1, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: null,
} satisfies BlastRadiusResponse;

const facts = {
  prFiles: [
    { path: 'src/a.ts', ranges: [{ start: 10, end: 20 }] },
    { path: 'src/new.ts', ranges: [{ start: 1, end: 5 }] },
  ],
  blast,
};

describe('brief answer validation', () => {
  it('drops invented, `..`, old-rename and past-the-cap paths; normalises `./`, `/`, `a/`, `b/`, backslashes, backticks and `:n-m` suffixes', () => {
    const out = validateAnswer(
      answer({
        risks: [
          risk(['./src/a.ts', '/src/a.ts', 'a/src/a.ts', 'b/src/a.ts', 'src\\a.ts', '`src/a.ts`', 'src/a.ts:3-9']),
          risk(['src/invented.ts', '../src/a.ts', 'src/../a.ts', 'src/old-name.ts', 'src/file-101.ts', 'SRC/A.TS']),
        ],
      }),
      facts,
    );
    expect(out.risks).toHaveLength(1);
    expect(out.risks[0]?.file_refs).toEqual(['src/a.ts', 'src/a.ts:3-9']);
    expect(out.droppedRisks).toBe(1);
    expect(normalisePath('"src/a.ts:7"')).toEqual({ path: 'src/a.ts', linePart: '7' });
    expect(normalisePath('..')).toBeNull();
    // a/ prefix retried only once
    const twice = validateAnswer(answer({ risks: [risk(['a/a/src/a.ts'])] }), facts);
    expect(twice.risks).toHaveLength(0);
    // an invalid line part is dropped, the file kept
    const bad = validateAnswer(answer({ risks: [risk(['src/a.ts:0', 'src/a.ts:9-3'])] }), facts);
    expect(bad.risks[0]?.file_refs).toEqual(['src/a.ts']);
  });

  it('keeps blast-only refs; a focus line must be in a changed range or at a caller location; out-of-range lines are dropped', () => {
    const out = validateAnswer(
      answer({
        risks: [risk(['src/caller.ts', 'src/sym.ts'])],
        review_focus: [
          { file: 'src/a.ts', line: 15, reason: 'in range' },
          { file: 'src/a.ts', line: 15, reason: 'duplicate' },
          { file: 'src/a.ts', line: 21, reason: 'out of range' },
          { file: 'src/caller.ts', line: 42, reason: 'caller location' },
          { file: 'src/caller.ts', line: 43, reason: 'blast file, wrong line' },
          { file: 'src/sym.ts', line: 1, reason: 'blast-only, not a PR file' },
          { file: 'src/a.ts:12', line: 12, reason: 'suffix is discarded' },
        ],
      }),
      facts,
    );
    expect(out.risks[0]?.file_refs).toEqual(['src/caller.ts', 'src/sym.ts']);
    expect(out.review_focus.map((f) => `${f.file}:${f.line}`)).toEqual([
      'src/a.ts:15',
      'src/caller.ts:42',
      'src/a.ts:12',
    ]);
    expect(out.droppedFocus).toBe(4);
    // only the first 15 ranges count: a line in range 16 is dropped
    const many = Array.from({ length: 16 }, (_, i) => ({ start: i * 10 + 1, end: i * 10 + 5 }));
    const capped = validateAnswer(
      answer({
        review_focus: [
          { file: 'src/big.ts', line: 143, reason: 'range 15' },
          { file: 'src/big.ts', line: 153, reason: 'range 16' },
        ],
      }),
      { prFiles: [{ path: 'src/big.ts', ranges: many }], blast: null },
    );
    expect(capped.review_focus.map((f) => f.line)).toEqual([143]);
  });

  it('stored risks have a title and ≥ 1 file ref; focus items have file, line ≥ 1 and reason', () => {
    const out = validateAnswer(
      answer({
        risks: [
          risk(['src/a.ts'], { title: '   ' }),
          risk([], { title: 'No refs' }),
          risk(['src/a.ts'], { title: 'Good' }),
        ],
        review_focus: [
          { file: 'src/a.ts', line: 12, reason: '  ' },
          { file: 'src/a.ts', line: 0, reason: 'zero' },
          { file: 'src/a.ts', line: 12, reason: 'ok' },
        ],
      }),
      facts,
    );
    expect(out.risks.map((r) => r.title)).toEqual(['Good']);
    expect(out.risks.every((r) => r.title.length > 0 && r.file_refs.length >= 1)).toBe(true);
    expect(out.review_focus).toEqual([{ file: 'src/a.ts', line: 12, reason: 'ok' }]);
    expect(() => validateAnswer(answer({ summary: '  \n ' }), facts)).toThrow();
  });

  it('caps at 6 risks by severity then model order and 8 focus items, and cuts texts to the caps', () => {
    const sev = ['low', 'high', 'medium', 'low', 'high', 'medium', 'low', 'high'] as const;
    const out = validateAnswer(
      answer({
        summary: 'S'.repeat(700),
        risks: sev.map((severity, i) =>
          risk(['src/a.ts'], { severity, title: `r${i}${'t'.repeat(200)}`, explanation: 'e'.repeat(700) }),
        ),
        review_focus: Array.from({ length: 10 }, (_, i) => ({
          file: 'src/a.ts',
          line: 10 + i,
          reason: 'x'.repeat(300),
        })),
      }),
      { prFiles: [{ path: 'src/a.ts', ranges: [{ start: 1, end: 100 }] }], blast: null },
    );
    expect(out.risks.map((r) => r.title.slice(0, 2))).toEqual(['r1', 'r4', 'r7', 'r2', 'r5', 'r0']);
    expect(out.droppedRisks).toBe(2);
    expect(out.review_focus).toHaveLength(8);
    expect(out.droppedFocus).toBe(2);
    expect(out.summary).toHaveLength(600);
    expect(out.summary.endsWith('…')).toBe(true);
    expect(out.risks.every((r) => r.title.length <= 120 && r.explanation.length <= 600)).toBe(true);
    expect(out.review_focus.every((f) => f.reason.length <= 200)).toBe(true);
  });
});
