import { describe, expect, it } from 'vitest';
import { PRIOR_PRS_LIMIT } from '../src/modules/blast/constants.js';
import { buildPriorPrs, parsePrRef, type HistoryCommit } from '../src/modules/blast/history.js';

const ctx = { repoFullName: 'me/app', repoName: 'app', selfNumber: 12 };
const commit = (over: Partial<HistoryCommit>): HistoryCommit => ({
  sha: 'sha1',
  message: 'chore: x',
  author: 'ann',
  date: '2026-01-02T10:00:00+02:00',
  ...over,
});
const merge = (n: number, owner = 'me', body = 'Add thing', date?: string) =>
  commit({ sha: `m${n}`, message: `Merge pull request #${n} from ${owner}/feat-${n}`, body, ...(date ? { date } : {}) });

describe('parsePrRef', () => {
  it('merge subject: head owner names the repo, title is the first non-empty body line', () => {
    expect(parsePrRef(merge(7, 'upstream', '\n\n  Fix the bug  \nmore'), ctx)).toMatchObject({
      number: 7,
      title: 'Fix the bug',
      url: 'https://github.com/upstream/app/pull/7',
    });
  });
  it('squash subject has no url: the repo it was opened in is unknown (e.g. inherited upstream history)', () => {
    expect(parsePrRef(commit({ message: 'feat: add x (#31)' }), ctx)).toMatchObject({
      number: 31,
      title: 'feat: add x',
      url: null,
    });
  });
  it('ignores ordinary commits', () => {
    expect(parsePrRef(commit({ message: 'fix typo' }), ctx)).toBeNull();
    expect(parsePrRef(commit({ message: 'mentions (#3) midway' }), ctx)).toBeNull();
  });
});

describe('buildPriorPrs', () => {
  it('groups by url, merges sorted unique files, converts date to ISO', () => {
    const out = buildPriorPrs(
      [
        { file: 'b.ts', commits: [merge(5)] },
        { file: 'a.ts', commits: [merge(5), merge(5)] },
      ],
      ctx,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      pr_number: 5,
      title: 'Add thing',
      files_overlap: ['a.ts', 'b.ts'],
      merged_at: '2026-01-02T08:00:00.000Z',
      author: 'ann',
      sha: 'm5',
      notes: '',
      url: 'https://github.com/me/app/pull/5',
    });
  });
  it('same number from different owners stays separate; excludes the PR itself', () => {
    const out = buildPriorPrs(
      [{ file: 'a.ts', commits: [merge(5, 'me'), merge(5, 'up'), merge(12, 'me'), merge(12, 'up')] }],
      ctx,
    );
    expect(out.map((p) => p.url).sort()).toEqual([
      'https://github.com/me/app/pull/5',
      'https://github.com/up/app/pull/12',
      'https://github.com/up/app/pull/5',
    ]);
  });
  it('sorts newest first and keeps at most PRIOR_PRS_LIMIT', () => {
    const commits = Array.from({ length: PRIOR_PRS_LIMIT + 3 }, (_, i) =>
      merge(100 + i, 'me', 't', `2026-02-0${i + 1}T00:00:00Z`),
    );
    const out = buildPriorPrs([{ file: 'a.ts', commits }], ctx);
    expect(out).toHaveLength(PRIOR_PRS_LIMIT);
    expect(out[0]!.pr_number).toBe(100 + PRIOR_PRS_LIMIT + 2);
    expect(out.map((p) => p.merged_at)).toEqual([...out.map((p) => p.merged_at)].sort().reverse());
  });
});
