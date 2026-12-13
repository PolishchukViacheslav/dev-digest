import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';

/**
 * Facade `getBlastRadius` over the persistent index: per-symbol cap, import-edge
 * reach up to BFS_DEPTH, honest degraded reasons, indexedSha. The service's
 * `repo` is patched (no Postgres); `codeIndex` methods throw so any parsing
 * path fails the test.
 */

type Edge = { fromFile: string; toFile: string };
type Caller = { fromPath: string; toSymbol: string; line: number; rank: number };

interface Fixture {
  flag?: boolean;
  state?: Partial<IndexState> | null;
  symbols?: Array<{ path: string; name: string; kind?: string }>;
  callers?: Caller[];
  edges?: Edge[];
  facts?: Record<string, { endpoints?: string[]; crons?: string[] }>;
}

function build(fx: Fixture) {
  const calls = { codeIndex: 0, importers: 0, facts: 0 };
  const boom = async () => {
    calls.codeIndex += 1;
    throw new Error('codeIndex must not be used');
  };
  const container = {
    config: { repoIntelEnabled: fx.flag ?? true },
    db: {} as never,
    codeIndex: { symbols: boom, references: boom } as never,
  } as never;
  const svc = new RepoIntelService(container);
  const state: IndexState | null =
    fx.state === null
      ? null
      : ({
          repoId: 'r1',
          status: 'full',
          filesIndexed: 1,
          filesSkipped: 0,
          durationMs: 1,
          lastIndexedSha: 'sha123',
          indexerVersion: 1,
          updatedAt: new Date(0),
          ...fx.state,
        } as IndexState);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    getRepoBasics: async () => null,
    tryGetIndexState: async () => state,
    getSymbolRows: async (_r: string, paths: string[]) =>
      (fx.symbols ?? [])
        .filter((s) => paths.includes(s.path))
        .map((s) => ({ ...s, kind: s.kind ?? 'function', exported: true, line: 1, endLine: 2, signature: null })),
    getResolvedCallers: async () => fx.callers ?? [],
    getImportersOf: async (_r: string, files: string[]) => {
      calls.importers += 1;
      return (fx.edges ?? []).filter((e) => files.includes(e.toFile));
    },
    getFileFacts: async (_r: string, files: string[]) => {
      calls.facts += 1;
      return files
        .filter((f) => fx.facts?.[f])
        .map((f) => ({ filePath: f, endpoints: fx.facts![f]!.endpoints ?? [], crons: fx.facts![f]!.crons ?? [] }));
    },
  };
  return { svc, calls };
}

describe('RepoIntel getBlastRadius (persistent index)', () => {
  it('caps callers per symbol, not in total', async () => {
    const callers: Caller[] = [
      ...Array.from({ length: MAX_CALLERS_PER_SYMBOL + 5 }, (_, i) => ({
        fromPath: `a${i}.ts`, toSymbol: 'A', line: 1, rank: 100 - i,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({ fromPath: `b${i}.ts`, toSymbol: 'B', line: 1, rank: 1 })),
    ];
    const { svc } = build({
      symbols: [{ path: 'src/h.ts', name: 'A' }, { path: 'src/h.ts', name: 'B' }],
      callers,
    });
    const r = await svc.getBlastRadius('r1', ['src/h.ts']);
    expect(r.callers.filter((c) => c.viaSymbol === 'A')).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(r.callers.filter((c) => c.viaSymbol === 'B')).toHaveLength(3);
    expect(r.degraded).toBe(false);
  });

  it('reaches endpoints through importers up to BFS_DEPTH', async () => {
    const { svc } = build({
      symbols: [{ path: 'src/helper.ts', name: 'h' }],
      callers: [{ fromPath: 'src/service.ts', toSymbol: 'h', line: 4, rank: 1 }],
      edges: [
        { fromFile: 'src/routes.ts', toFile: 'src/service.ts' },
        { fromFile: 'src/app.ts', toFile: 'src/routes.ts' },
      ],
      facts: {
        'src/routes.ts': { endpoints: ['GET /x'] },
        'src/app.ts': { endpoints: ['GET /health'] }, // hop 3: out of reach
      },
    });
    const r = await svc.getBlastRadius('r1', ['src/helper.ts']);
    expect(r.factsByFile?.['src/service.ts']?.endpoints).toEqual(['GET /x']);
    expect(r.impactedEndpoints).toEqual(['GET /x']);
  });

  it('full index never touches codeIndex', async () => {
    const { svc, calls } = build({
      symbols: [{ path: 'src/h.ts', name: 'h' }],
      callers: [{ fromPath: 'src/s.ts', toSymbol: 'h', line: 1, rank: 1 }],
    });
    await svc.getBlastRadius('r1', ['src/h.ts']);
    expect(calls.codeIndex).toBe(0);
    expect(calls.facts).toBe(1);
  });

  it('partial → index_partial with data', async () => {
    const { svc } = build({
      state: { status: 'partial' },
      symbols: [{ path: 'src/h.ts', name: 'h' }],
      callers: [{ fromPath: 'src/s.ts', toSymbol: 'h', line: 1, rank: 1 }],
    });
    const r = await svc.getBlastRadius('r1', ['src/h.ts']);
    expect(r.degraded).toBe(true);
    expect(r.reason).toBe('index_partial');
    expect(r.callers).toHaveLength(1);
  });

  it('flag off → flag_off', async () => {
    const { svc } = build({ flag: false });
    const r = await svc.getBlastRadius('r1', ['src/h.ts']);
    expect(r).toMatchObject({ degraded: true, reason: 'flag_off' });
  });

  it('failed → index_failed; no state row → no_data', async () => {
    const failed = await build({ state: { status: 'failed' } }).svc.getBlastRadius('r1', ['a.ts']);
    expect(failed).toMatchObject({ degraded: true, reason: 'index_failed' });
    const none = await build({ state: null }).svc.getBlastRadius('r1', ['a.ts']);
    expect(none).toMatchObject({ degraded: true, reason: 'no_data' });
  });

  it('indexedSha = lastIndexedSha', async () => {
    const { svc } = build({
      state: { lastIndexedSha: 'abc999' },
      symbols: [{ path: 'src/h.ts', name: 'h' }],
    });
    const r = await svc.getBlastRadius('r1', ['src/h.ts']);
    expect(r.indexedSha).toBe('abc999');
  });
});
