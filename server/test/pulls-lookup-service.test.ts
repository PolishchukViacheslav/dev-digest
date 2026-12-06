import { describe, expect, it, vi } from 'vitest';
import type { GitHubClient, PrDetail, PrMeta } from '@devdigest/shared';
import { PullLookupService } from '../src/modules/pulls/service.js';
import type { PullLookupStore } from '../src/modules/pulls/ports.js';

const REPO = { id: 'repo-1', owner: 'acme', name: 'api', fullName: 'acme/api' };

const meta = (n: number): PrMeta => ({
  id: `pr-${n}`,
  number: n,
  title: `PR ${n}`,
  author: 'dev',
  branch: 'feat',
  base: 'main',
  head_sha: 'abc',
  additions: 1,
  deletions: 0,
  files_count: 1,
  status: 'closed',
});

function fakeStore(stored: PrMeta[] = []): PullLookupStore & { upserted: PrMeta[] } {
  const upserted: PrMeta[] = [];
  return {
    upserted,
    findRepo: async (ws, id) => (ws === 'ws' && id === REPO.id ? REPO : null),
    findByNumber: async (_ws, _repo, n) => stored.find((p) => p.number === n) ?? null,
    upsert: async (_ws, _repo, pr) => {
      upserted.push(pr);
      return { ...pr, id: 'new-id' };
    },
  };
}

function fakeGitHub(getPullRequest: GitHubClient['getPullRequest']) {
  return async () => ({ getPullRequest }) as unknown as GitHubClient;
}

describe('PullLookupService.getByNumber', () => {
  it('returns a stored PR without calling GitHub', async () => {
    const gh = vi.fn();
    const svc = new PullLookupService({ store: fakeStore([meta(3)]), github: fakeGitHub(gh) });
    await expect(svc.getByNumber('ws', REPO.id, 3)).resolves.toMatchObject({ id: 'pr-3', number: 3 });
    expect(gh).not.toHaveBeenCalled();
  });

  it('imports a PR that is not stored yet from GitHub', async () => {
    const store = fakeStore();
    const detail = { ...meta(3), id: undefined, body: 'b', files: [], commits: [] } as PrDetail;
    const gh = vi.fn(async () => detail);
    const svc = new PullLookupService({ store, github: fakeGitHub(gh) });
    const out = await svc.getByNumber('ws', REPO.id, 3);
    expect(gh).toHaveBeenCalledWith({ owner: 'acme', name: 'api' }, 3);
    expect(store.upserted[0]?.number).toBe(3);
    expect(out.id).toBe('new-id');
  });

  it('answers 404 with the repo name when GitHub has no such PR', async () => {
    const gh = vi.fn(async () => {
      throw Object.assign(new Error('Not Found'), { status: 404 });
    });
    const svc = new PullLookupService({ store: fakeStore(), github: fakeGitHub(gh) });
    await expect(svc.getByNumber('ws', REPO.id, 999)).rejects.toMatchObject({
      statusCode: 404,
      message: 'PR #999 does not exist in acme/api',
    });
  });

  it('answers 503 when the PR is not stored and GitHub is not configured', async () => {
    const svc = new PullLookupService({
      store: fakeStore(),
      github: async () => {
        throw new Error('no token');
      },
    });
    await expect(svc.getByNumber('ws', REPO.id, 3)).rejects.toMatchObject({ statusCode: 503, code: 'github_unavailable' });
  });

  it('keeps tenancy: a repo of another workspace is not found', async () => {
    const svc = new PullLookupService({ store: fakeStore(), github: fakeGitHub(vi.fn()) });
    await expect(svc.getByNumber('other-ws', REPO.id, 3)).rejects.toMatchObject({ statusCode: 404, message: 'Repo not found' });
  });
});
