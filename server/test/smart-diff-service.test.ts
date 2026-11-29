import { describe, expect, it } from 'vitest';
import { SmartDiffResponse } from '@devdigest/shared';
import {
  buildSmartDiff,
  selectLatestReviewPerAgent,
  type ReviewAnchors,
  type SmartDiffSource,
} from '../src/modules/smart-diff/domain.js';
import type { SmartDiffStore } from '../src/modules/smart-diff/ports.js';
import { SmartDiffService } from '../src/modules/smart-diff/service.js';
import {
  ReviewRepoSmartDiffStore,
  type PullReviewReads,
} from '../src/modules/smart-diff/repository.js';
import { NotFoundError } from '../src/platform/errors.js';

const file = (path: string, additions = 1, deletions = 0) => ({ path, additions, deletions });
const review = (
  agentId: string | null,
  createdAt: string,
  findings: [string, number][],
): ReviewAnchors => ({
  agentId,
  createdAt: new Date(createdAt),
  findings: findings.map(([f, startLine]) => ({ file: f, startLine })),
});

/** In-memory store: one PR in workspace ws1. Records every call. */
class InMemorySmartDiffStore implements SmartDiffStore {
  calls: [string, string][] = [];
  constructor(private readonly source: SmartDiffSource) {}
  async loadPull(workspaceId: string, prId: string) {
    this.calls.push([workspaceId, prId]);
    return workspaceId === 'ws1' && prId === 'pr1' ? this.source : null;
  }
}

describe('buildSmartDiff', () => {
  it('returns all five groups in core→tests→wiring→docs→boilerplate order, empty ones with files: []', () => {
    const d = buildSmartDiff([file('README.md'), file('src/a.ts')], []);
    expect(d.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(d.groups[1]!.files).toEqual([]);
    expect(d.groups[3]!.files.map((f) => f.path)).toEqual(['README.md']);
  });

  it('keeps GitHub order inside a group and puts lock files in boilerplate', () => {
    const d = buildSmartDiff(
      [file('src/b.ts'), file('package-lock.json'), file('src/a.ts'), file('src/a.test.ts')],
      [],
    );
    expect(d.groups[0]!.files.map((f) => f.path)).toEqual(['src/b.ts', 'src/a.ts']);
    expect(d.groups[1]!.files.map((f) => f.path)).toEqual(['src/a.test.ts']);
    expect(d.groups[4]!.files.map((f) => f.path)).toEqual(['package-lock.json']);
  });

  it('finding_lines are sorted and de-duplicated; anchors for files not in the PR are ignored', () => {
    const anchors = [12, 3, 12].map((startLine) => ({ file: 'src/a.ts', startLine }));
    const d = buildSmartDiff([file('src/a.ts')], [...anchors, { file: 'gone.ts', startLine: 1 }]);
    expect(d.groups[0]!.files).toEqual([
      { path: 'src/a.ts', pseudocode_summary: null, additions: 1, deletions: 0, finding_lines: [3, 12] },
    ]);
    expect(JSON.stringify(d)).not.toContain('gone.ts');
  });

  it('split_suggestion is minimal and total_lines sums additions+deletions', () => {
    const d = buildSmartDiff([file('a.ts', 10, 2), file('b.md', 3, 4)], []);
    expect(d.split_suggestion).toEqual({ too_big: false, total_lines: 19, proposed_splits: [] });
  });
});

describe('selectLatestReviewPerAgent', () => {
  it('drops an older review of the same agent, keeps other agents, null agent_id is one bucket', () => {
    const oldA = review('A', '2026-11-01T10:00:00Z', [['a.ts', 5]]);
    const newA = review('A', '2026-11-02T10:00:00Z', [['a.ts', 12]]);
    const b = review('B', '2026-11-01T09:00:00Z', [['a.ts', 7]]);
    const oldNone = review(null, '2026-10-01T00:00:00Z', [['a.ts', 1]]);
    const newNone = review(null, '2026-10-02T00:00:00Z', [['a.ts', 2]]);
    const latest = selectLatestReviewPerAgent([oldA, b, oldNone, newA, newNone]);
    expect(latest).toHaveLength(3);
    expect(latest).toEqual(expect.arrayContaining([newA, b, newNone]));
  });

  it('does not depend on input order', () => {
    const rs = [
      review('A', '2026-11-01T10:00:00Z', [['a.ts', 5]]),
      review('A', '2026-11-02T10:00:00Z', [['a.ts', 12]]),
    ];
    expect(selectLatestReviewPerAgent(rs)).toEqual(selectLatestReviewPerAgent([...rs].reverse()));
  });
});

describe('SmartDiffService.getForPull', () => {
  const files = [file('src/a.ts', 5, 1), file('src/a.test.ts'), file('pnpm-lock.yaml', 300, 200)];

  it('throws NotFoundError when the PR is not in the workspace', async () => {
    const svc = new SmartDiffService({ store: new InMemorySmartDiffStore({ files, reviews: [] }) });
    await expect(svc.getForPull('ws2', 'pr1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('groups files before any review exists (all finding_lines empty)', async () => {
    const svc = new SmartDiffService({ store: new InMemorySmartDiffStore({ files, reviews: [] }) });
    const d = await svc.getForPull('ws1', 'pr1');
    expect(d.groups.flatMap((g) => g.files).every((f) => f.finding_lines.length === 0)).toBe(true);
    expect(d.groups.map((g) => g.files.length)).toEqual([1, 1, 0, 0, 1]);
  });

  it('finding_lines come from the latest review per agent only', async () => {
    const reviews = [
      review('A', '2026-11-01T10:00:00Z', [['src/a.ts', 5]]),
      review('A', '2026-11-02T10:00:00Z', [['src/a.ts', 12]]),
      review('B', '2026-11-01T11:00:00Z', [['src/a.ts', 3], ['src/a.test.ts', 9]]),
    ];
    const svc = new SmartDiffService({ store: new InMemorySmartDiffStore({ files, reviews }) });
    const d = await svc.getForPull('ws1', 'pr1');
    expect(d.groups[0]!.files[0]!.finding_lines).toEqual([3, 12]);
    expect(d.groups[1]!.files[0]!.finding_lines).toEqual([9]);
  });

  it('passes the workspaceId to the store and the result passes SmartDiffResponse.parse', async () => {
    const store = new InMemorySmartDiffStore({ files, reviews: [] });
    const d = await new SmartDiffService({ store }).getForPull('ws1', 'pr1');
    expect(store.calls).toEqual([['ws1', 'pr1']]);
    expect(() => SmartDiffResponse.parse(d)).not.toThrow();
    expect(d.split_suggestion.total_lines).toBe(507);
  });
});

describe('ReviewRepoSmartDiffStore (over a fake review store)', () => {
  const pullRow = { id: 'pr1' } as Awaited<ReturnType<PullReviewReads['getPull']>>;
  const reads = (overrides: Partial<PullReviewReads> = {}): PullReviewReads => ({
    getPull: async (ws, id) => (ws === 'ws1' && id === 'pr1' ? pullRow : undefined),
    getPrFiles: async () =>
      [{ id: 'f1', prId: 'pr1', path: 'src/a.ts', additions: 2, deletions: 1, patch: '@@' }] as Awaited<
        ReturnType<PullReviewReads['getPrFiles']>
      >,
    reviewsForPull: async () =>
      [
        {
          review: { kind: 'review', agentId: 'A', createdAt: new Date('2026-11-02T00:00:00Z') },
          findings: [{ file: 'src/a.ts', startLine: 4 }],
        },
        {
          review: { kind: 'summary', agentId: 'A', createdAt: new Date('2026-11-03T00:00:00Z') },
          findings: [{ file: 'src/a.ts', startLine: 99 }],
        },
      ] as unknown as Awaited<ReturnType<PullReviewReads['reviewsForPull']>>,
    ...overrides,
  });

  it('returns null for a PR outside the workspace without reading its files or reviews', async () => {
    let touched = false;
    const store = new ReviewRepoSmartDiffStore(
      reads({
        getPrFiles: async () => ((touched = true), []),
        reviewsForPull: async () => ((touched = true), []),
      }),
    );
    expect(await store.loadPull('ws2', 'pr1')).toBeNull();
    expect(touched).toBe(false);
  });

  it('maps rows to domain types and keeps only kind=review', async () => {
    const source = await new ReviewRepoSmartDiffStore(reads()).loadPull('ws1', 'pr1');
    expect(source).toEqual({
      files: [{ path: 'src/a.ts', additions: 2, deletions: 1 }],
      reviews: [
        {
          agentId: 'A',
          createdAt: new Date('2026-11-02T00:00:00Z'),
          findings: [{ file: 'src/a.ts', startLine: 4 }],
        },
      ],
    });
  });
});
