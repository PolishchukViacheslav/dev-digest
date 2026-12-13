import { describe, it, expect } from 'vitest';
import {
  allReachedFiles,
  capPerSymbol,
  enclosingFromRows,
  expandReach,
  initReach,
  labelCallers,
  pickChangedSymbols,
  planBlast,
  shouldExpand,
  unionFacts,
} from '../src/modules/repo-intel/domain/blast.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

const caller = (viaSymbol: string, rank: number, file = `f${rank}.ts`) => ({
  file, symbol: 's', viaSymbol, line: 1, rank,
});

describe('planBlast', () => {
  const ok = { status: 'full' };
  it('flag off, no state, bad status, empty diff', () => {
    expect(planBlast({ flagEnabled: false, state: ok, changedFileCount: 1 })).toEqual({ kind: 'fallback', reason: 'flag_off' });
    expect(planBlast({ flagEnabled: true, state: null, changedFileCount: 1 })).toEqual({ kind: 'fallback', reason: 'no_data' });
    expect(planBlast({ flagEnabled: true, state: { status: 'failed' }, changedFileCount: 1 })).toEqual({ kind: 'fallback', reason: 'index_failed' });
    expect(planBlast({ flagEnabled: true, state: { status: 'degraded', degradedReason: 'repo_too_large' }, changedFileCount: 1 })).toEqual({ kind: 'fallback', reason: 'repo_too_large' });
    expect(planBlast({ flagEnabled: true, state: ok, changedFileCount: 0 })).toEqual({ kind: 'fallback', reason: 'no_data' });
  });
  it('full and partial go persistent', () => {
    expect(planBlast({ flagEnabled: true, state: ok, changedFileCount: 1 })).toEqual({ kind: 'persistent', partial: false });
    expect(planBlast({ flagEnabled: true, state: { status: 'partial' }, changedFileCount: 1 })).toEqual({ kind: 'persistent', partial: true });
  });
});

describe('pickChangedSymbols / labelCallers', () => {
  it('skips Class.method, dedups by name+file, keeps unique names', () => {
    const r = pickChangedSymbols([
      { path: 'a.ts', name: 'A', kind: 'class', line: 1 },
      { path: 'a.ts', name: 'A.run', kind: 'method', line: 2 },
      { path: 'a.ts', name: 'A', kind: 'class', line: 1 },
      { path: 'b.ts', name: 'A', kind: 'class', line: 1 },
    ]);
    expect(r.changedSymbols).toHaveLength(2);
    expect(r.names).toEqual(['A']);
  });

  it('labels enclosing symbol (file basename fallback), dedups, sorts by rank desc', () => {
    const syms = new Map([['x/c.ts', [{ path: 'x/c.ts', name: 'outer', kind: 'function', line: 3 }]]]);
    expect(enclosingFromRows(syms.get('x/c.ts')!, 10)).toBe('outer');
    expect(enclosingFromRows(syms.get('x/c.ts')!, 2)).toBeNull();
    const out = labelCallers(
      [
        { fromPath: 'x/c.ts', toSymbol: 'h', line: 10, rank: 1 },
        { fromPath: 'x/c.ts', toSymbol: 'h', line: 11, rank: 1 },
        { fromPath: 'y/d.ts', toSymbol: 'h', line: 1, rank: 5 },
      ],
      syms,
    );
    expect(out.map((c) => [c.file, c.symbol])).toEqual([['y/d.ts', 'd.ts'], ['x/c.ts', 'outer']]);
  });
});

describe('capPerSymbol', () => {
  it('caps per viaSymbol so a low-ranked symbol keeps its callers', () => {
    const rows = [
      ...Array.from({ length: 5 }, (_, i) => caller('hot', 100 - i)),
      caller('cold', 1),
    ];
    const out = capPerSymbol(rows, 2);
    expect(out.filter((c) => c.viaSymbol === 'hot')).toHaveLength(2);
    expect(out.filter((c) => c.viaSymbol === 'cold')).toHaveLength(1);
  });
  it('defaults to MAX_CALLERS_PER_SYMBOL', () => {
    const rows = Array.from({ length: MAX_CALLERS_PER_SYMBOL + 5 }, (_, i) => caller('s', 100 - i));
    expect(capPerSymbol(rows)).toHaveLength(MAX_CALLERS_PER_SYMBOL);
  });
});

describe('reach BFS + unionFacts', () => {
  it('expands one hop over importers, keeps origins, stops at depth', () => {
    const reach = initReach(['c.ts', 'c.ts']);
    expect(shouldExpand(1, reach)).toBe(BFS_DEPTH > 1);
    expandReach(reach, [
      { fromFile: 'route.ts', toFile: 'c.ts' },
      { fromFile: 'route.ts', toFile: 'unrelated.ts' },
      { fromFile: 'c.ts', toFile: 'c.ts' },
    ]);
    expect([...reach.reached.get('c.ts')!].sort()).toEqual(['c.ts', 'route.ts']);
    expect([...reach.frontier.keys()]).toEqual(['route.ts']);
    expect(shouldExpand(BFS_DEPTH, reach)).toBe(false);
    expandReach(reach, []);
    expect(reach.frontier.size).toBe(0);
    expect(shouldExpand(1, reach)).toBe(false);
    expect(allReachedFiles(reach.reached).sort()).toEqual(['c.ts', 'route.ts']);
  });

  it('unions facts per caller file and flat endpoints', () => {
    const reached = new Map([
      ['a.ts', new Set(['a.ts', 'r.ts'])],
      ['b.ts', new Set(['b.ts'])],
    ]);
    const { factsByFile, impactedEndpoints } = unionFacts(reached, [
      { filePath: 'r.ts', endpoints: ['GET /x'], crons: ['0 * * * *'] },
      { filePath: 'a.ts', endpoints: ['GET /x', 'POST /y'], crons: [] },
    ]);
    expect(factsByFile['a.ts']!.endpoints.sort()).toEqual(['GET /x', 'POST /y']);
    expect(factsByFile['a.ts']!.crons).toEqual(['0 * * * *']);
    expect(factsByFile['b.ts']).toEqual({ endpoints: [], crons: [] });
    expect(impactedEndpoints.sort()).toEqual(['GET /x', 'POST /y']);
  });
});
