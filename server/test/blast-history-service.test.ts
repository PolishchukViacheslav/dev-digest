import { describe, expect, it, vi } from 'vitest';
import { PriorPrsResponse } from '@devdigest/shared';
import { NotFoundError } from '../src/platform/errors.js';
import { BlastService } from '../src/modules/blast/service.js';
import type { HistoryPull } from '../src/modules/blast/ports.js';
import { MockGitClient } from '../src/adapters/mocks.js';

const pull: HistoryPull = {
  number: 12,
  repoOwner: 'me',
  repoName: 'app',
  repoFullName: 'me/app',
  hasClone: true,
  files: ['a.ts', 'b.ts'],
};

function setup(p: HistoryPull | null = pull, git = new MockGitClient()) {
  const store = { loadHistoryPull: vi.fn(async () => p) };
  const service = new BlastService({
    store: { loadPull: vi.fn(async () => null) },
    index: { getBlastRadius: vi.fn() },
    history: { store, git },
  });
  return { service, git, log: { info: vi.fn(), warn: vi.fn() } };
}

describe('BlastService.getHistory', () => {
  it('PR outside the workspace → NotFoundError', async () => {
    await expect(setup(null).service.getHistory('ws', 'pr')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('repo without a clone → degraded, git untouched', async () => {
    const { service, git, log } = setup({ ...pull, hasClone: false });
    const spy = vi.spyOn(git, 'log');
    expect(await service.getHistory('ws', 'pr', log)).toEqual({ history: [], degraded: true });
    expect(spy).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalled();
  });

  it('git throwing → degraded with a warning', async () => {
    const { service, git, log } = setup();
    vi.spyOn(git, 'log').mockRejectedValue(new Error('not a git repo'));
    expect(await service.getHistory('ws', 'pr', log)).toEqual({ history: [], degraded: true });
    expect(log.warn).toHaveBeenCalled();
  });

  it('happy path: one first-parent log per file, PR built, schema-valid', async () => {
    const git = new MockGitClient({
      commits: {
        'a.ts': [
          { sha: 's1', message: 'Merge pull request #3 from me/x', body: 'Earlier work', author: 'ann', date: '2026-01-01T00:00:00Z' },
          { sha: 's2', message: 'Merge pull request #12 from me/self', body: 'self', author: 'ann', date: '2026-01-05T00:00:00Z' },
        ],
        'b.ts': [{ sha: 's3', message: 'refactor (#4)', author: 'bob', date: '2026-01-03T00:00:00Z' }],
      },
    });
    const { service } = setup(pull, git);
    const spy = vi.spyOn(git, 'log');
    const res = await service.getHistory('ws', 'pr');
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith({ owner: 'me', name: 'app' }, 'a.ts', { firstParent: true, maxCount: 20 });
    expect(PriorPrsResponse.safeParse(res).success).toBe(true);
    expect(res.degraded).toBe(false);
    expect(res.history.map((p) => [p.pr_number, p.files_overlap])).toEqual([
      [4, ['b.ts']],
      [3, ['a.ts']],
    ]);
  });
});
