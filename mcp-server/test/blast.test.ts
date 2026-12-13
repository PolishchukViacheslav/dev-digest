import { describe, expect, it, vi } from 'vitest';
import type { ApiBlastRadius } from '../src/api/types.js';
import { githubLineUrl, shapeBlast } from '../src/core/blast.js';
import { REPOS } from './fixtures.js';
import { connect, fakeApi } from './helpers.js';

const SHA = '92268dc92dc69b7cdfa94104276b46e0662a3c73';

const BLAST: ApiBlastRadius = {
  changed_symbols: [
    { name: 'canonicalCloneUrl', file: 'server/src/modules/repos/helpers.ts', kind: 'function' },
    { name: 'stripGitSuffix', file: 'server/src/modules/repos/helpers.ts', kind: 'function' },
  ],
  downstream: [
    {
      symbol: 'canonicalCloneUrl',
      file: 'server/src/modules/repos/helpers.ts',
      rank: 0.4,
      callers: [
        { name: 'runCloneJob', file: 'server/src/modules/repos/service.ts', line: 56, rank: 0.4, endpoints: ['GET /repos'], crons: [] },
        { name: 'refresh', file: 'server/src/modules/repos/service.ts', line: 122, rank: 0.4, endpoints: ['GET /repos'], crons: [] },
      ],
      endpoints_affected: ['GET /repos', 'POST /repos'],
      crons_affected: [],
    },
  ],
  summary: '2 changed symbols · 2 callers · 2 endpoints · 0 crons',
  counts: { symbols: 2, callers: 2, endpoints: 2, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: SHA,
};

describe('shapeBlast', () => {
  it('returns the shared BlastRadius shape plus a GitHub link per caller at the indexed commit', () => {
    const out = shapeBlast(BLAST, 'PolishchukViacheslav/dev-digest');
    expect(out.changed_symbols).toEqual(BLAST.changed_symbols);
    expect(out.summary).toBe(BLAST.summary);
    expect(out.counts).toEqual(BLAST.counts);
    expect(out.downstream[0]).toMatchObject({
      symbol: 'canonicalCloneUrl',
      endpoints_affected: ['GET /repos', 'POST /repos'],
      crons_affected: [],
    });
    expect(out.downstream[0]?.callers[0]).toEqual({
      name: 'runCloneJob',
      file: 'server/src/modules/repos/service.ts',
      line: 56,
      url: `https://github.com/PolishchukViacheslav/dev-digest/blob/${SHA}/server/src/modules/repos/service.ts#L56`,
    });
    // Ranking internals of the route stay in DevDigest.
    expect(out.downstream[0]?.callers[0]).not.toHaveProperty('rank');
  });

  it('keeps a changed symbol without callers in changed_symbols only', () => {
    const out = shapeBlast(BLAST, 'o/r');
    expect(out.changed_symbols.map((s) => s.name)).toContain('stripGitSuffix');
    expect(out.downstream.map((d) => d.symbol)).not.toContain('stripGitSuffix');
  });

  it('gives no link without an index sha', () => {
    expect(githubLineUrl('o/r', null, 'a.ts', 1)).toBeNull();
  });
});

describe('get_blast_radius', () => {
  it('refreshes the PR files, then returns the route map', async () => {
    const getPull = vi.fn(async () => ({ id: 'pr-9', number: 9, title: 'refactor(repos)', status: 'open', head_sha: 's', files: [] }));
    const api = fakeApi({
      listRepos: async () => REPOS,
      getPullByNumber: async () => ({ id: 'pr-9', number: 9, title: 'refactor(repos)', status: 'open', head_sha: 's' }),
      getPull,
      getBlast: async () => BLAST,
    });
    const { client } = await connect(api);
    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'PolishchukViacheslav/dev-digest', pr: 9 } });
    expect(res.isError).toBeFalsy();
    expect(getPull).toHaveBeenCalledWith('pr-9');
    expect((res.structuredContent as { hint?: string }).hint).toBeUndefined();
    expect(res.structuredContent).toMatchObject({
      pr: { repo: 'PolishchukViacheslav/dev-digest', number: 9 },
      summary: BLAST.summary,
      degraded: false,
      changed_symbols: BLAST.changed_symbols,
      downstream: [
        {
          symbol: 'canonicalCloneUrl',
          callers: [
            { file: 'server/src/modules/repos/service.ts', line: 56 },
            { file: 'server/src/modules/repos/service.ts', line: 122 },
          ],
          endpoints_affected: ['GET /repos', 'POST /repos'],
          crons_affected: [],
        },
      ],
    });
  });

  it('passes an incomplete index through with its reason', async () => {
    const api = fakeApi({
      listRepos: async () => REPOS,
      getPullByNumber: async () => ({ id: 'pr-1', number: 1, title: 't', status: 'open', head_sha: 's' }),
      getPull: async () => ({ id: 'pr-1', number: 1, title: 't', status: 'open', head_sha: 's', files: [] }),
      getBlast: async () => ({ ...BLAST, changed_symbols: [], downstream: [], counts: { symbols: 0, callers: 0, endpoints: 0, crons: 0 }, degraded: true, reason: 'no_data', indexed_sha: null }),
    });
    const { client } = await connect(api);
    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/payments-api', pr: 1 } });
    expect(res.structuredContent).toMatchObject({ degraded: true, reason: 'no_data', changed_symbols: [], downstream: [], indexed_sha: null });
    expect((res.structuredContent as { hint?: string }).hint).toMatch(/incomplete \(no_data\).*Resync/);
  });

  it('points to the right PR number when it does not exist', async () => {
    const { ApiError } = await import('../src/api/client.js');
    const api = fakeApi({
      listRepos: async () => REPOS,
      getPullByNumber: async () => {
        throw new ApiError(404, 'not_found', 'nope');
      },
    });
    const { client } = await connect(api);
    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/payments-api', pr: 404 } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/PR #404 does not exist in acme\/payments-api/);
  });
});
