import { describe, it, expect, vi } from 'vitest';
import { BlastRadius, BlastRadiusResponse } from '@devdigest/shared';
import { NotFoundError } from '../src/platform/errors.js';
import { BlastService } from '../src/modules/blast/service.js';
import { ReviewRepoBlastStore, type PullFileReads } from '../src/modules/blast/repository.js';
import type { BlastPullStore } from '../src/modules/blast/ports.js';
import type { BlastResult } from '../src/modules/repo-intel/types.js';

const full: BlastResult = {
  changedSymbols: [{ name: 'h', file: 'src/h.ts', kind: 'function' }],
  callers: [{ viaSymbol: 'h', file: 'src/s.ts', symbol: 'run', line: 7, rank: 2 }],
  impactedEndpoints: ['GET /x'],
  factsByFile: { 'src/s.ts': { endpoints: ['GET /x'], crons: [] } },
  degraded: false,
  indexedSha: 'abc123',
};

function setup(opts: { pull?: { repoId: string; files: string[] } | null; result?: BlastResult } = {}) {
  const pull = opts.pull === undefined ? { repoId: 'repo-1', files: ['src/h.ts', 'src/gone.ts'] } : opts.pull;
  const store: BlastPullStore = { loadPull: vi.fn(async () => pull) };
  const getBlastRadius = vi.fn(async () => opts.result ?? full);
  const log = { info: vi.fn() };
  return { service: new BlastService({ store, index: { getBlastRadius } }), store, getBlastRadius, log };
}

describe('BlastService', () => {
  it('PR outside the workspace → NotFoundError, index not called', async () => {
    const { service, getBlastRadius } = setup({ pull: null });
    await expect(service.getForPull('ws', 'pr')).rejects.toBeInstanceOf(NotFoundError);
    expect(getBlastRadius).not.toHaveBeenCalled();
  });

  it('calls getBlastRadius exactly once with repoId and every persisted path, deleted included', async () => {
    const { service, getBlastRadius } = setup();
    await service.getForPull('ws', 'pr');
    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    expect(getBlastRadius).toHaveBeenCalledWith('repo-1', ['src/h.ts', 'src/gone.ts']);
  });

  it('response parses BlastRadius and BlastRadiusResponse', async () => {
    const { service } = setup();
    const r = await service.getForPull('ws', 'pr');
    expect(BlastRadiusResponse.safeParse(r).success).toBe(true);
    expect(BlastRadius.safeParse(r).success).toBe(true);
    expect(r.counts).toMatchObject({ symbols: 1, callers: 1, endpoints: 1 });
  });

  it('logs one line with source index + indexed_sha; fallback when degraded', async () => {
    const a = setup();
    await a.service.getForPull('ws', 'pr', a.log);
    expect(a.log.info).toHaveBeenCalledTimes(1);
    const [obj, msg] = a.log.info.mock.calls[0]!;
    expect(msg).toBe('blast: read repo-intel index');
    expect(obj).toMatchObject({ source: 'index', indexed_sha: 'abc123', repoId: 'repo-1', callers: 1 });

    const b = setup({ result: { changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'no_data' } });
    await b.service.getForPull('ws', 'pr', b.log);
    expect(b.log.info.mock.calls[0]![0]).toMatchObject({ source: 'fallback', reason: 'no_data', indexed_sha: null });

    const c = setup({ result: { ...full, degraded: true, reason: 'index_partial' } });
    await c.service.getForPull('ws', 'pr', c.log);
    expect(c.log.info.mock.calls[0]![0]).toMatchObject({ source: 'index', reason: 'index_partial', indexed_sha: 'abc123' });
  });
});

describe('ReviewRepoBlastStore', () => {
  it('maps PullFileReads rows to paths; unknown PR → null', async () => {
    const reads = {
      getPull: vi.fn(async (_ws: string, id: string) => (id === 'pr' ? { id: 'pr', repoId: 'repo-1' } : undefined)),
      getPrFiles: vi.fn(async () => [{ path: 'a.ts' }, { path: 'b.ts' }]),
    } as unknown as PullFileReads;
    const store = new ReviewRepoBlastStore(reads);
    await expect(store.loadPull('ws', 'pr')).resolves.toEqual({ repoId: 'repo-1', files: ['a.ts', 'b.ts'] });
    await expect(store.loadPull('ws', 'other')).resolves.toBeNull();
    expect(reads.getPrFiles).toHaveBeenCalledTimes(1);
  });
});
