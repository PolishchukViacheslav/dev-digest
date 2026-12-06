import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';

/** Facade reads added for the onboarding tour. No Postgres: the service's repository is patched. */
function build(
  flag: boolean,
  repo: {
    ranked?: Array<{ path: string; rank: number }>;
    edges?: Array<{ fromFile: string; toFile: string }>;
    facts?: Array<{ filePath: string; endpoints: string[]; crons: string[] }>;
  } = {},
): RepoIntelService {
  const svc = new RepoIntelService({ config: { repoIntelEnabled: flag }, db: {} as never } as never);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    getRankedPaths: async () => repo.ranked ?? [],
    getEdges: async () => repo.edges ?? [],
    getAllFileFacts: async () => repo.facts ?? [],
  };
  return svc;
}

describe('repo-intel onboarding reads', () => {
  it('getCriticalPaths breaks rank ties by path; flag off → [] for both new reads', async () => {
    const ranked = [
      { path: 'b.ts', rank: 1 },
      { path: 'a.ts', rank: 1 },
      { path: 'z.ts', rank: 0.5 },
      { path: 'y.ts', rank: 0.5 },
    ];
    const edges = [
      { fromFile: 'a.ts', toFile: 'z.ts' },
      { fromFile: 'a.ts', toFile: 'y.ts' },
      { fromFile: 'b.ts', toFile: 'y.ts' },
    ];
    const first = await build(true, { ranked, edges }).getCriticalPaths('r1');
    const second = await build(true, {
      ranked: [...ranked].reverse(),
      edges: [...edges].reverse(),
    }).getCriticalPaths('r1');
    expect(first).toEqual([
      ['a.ts', 'y.ts'],
      ['b.ts', 'y.ts'],
      // roots with rank 0.5 follow; they have no outgoing edges so they yield no chain
    ]);
    expect(second).toEqual(first);

    const off = build(false, { ranked, edges, facts: [{ filePath: 'a.ts', endpoints: ['GET /x'], crons: [] }] });
    await expect(off.getRankedFiles('r1')).resolves.toEqual([]);
    await expect(off.getRepoFileFacts('r1')).resolves.toEqual([]);
  });

  it('getRankedFiles returns every row; getRepoFileFacts maps rows', async () => {
    const svc = build(true, {
      ranked: [{ path: 'a.ts', rank: 2 }],
      facts: [{ filePath: 'a.ts', endpoints: ['GET /x'], crons: ['0 * * * *'] }],
    });
    await expect(svc.getRankedFiles('r1')).resolves.toEqual([{ path: 'a.ts', rank: 2 }]);
    await expect(svc.getRepoFileFacts('r1')).resolves.toEqual([
      { file: 'a.ts', endpoints: ['GET /x'], crons: ['0 * * * *'] },
    ]);
  });
});
