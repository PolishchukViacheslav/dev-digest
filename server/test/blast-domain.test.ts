import { describe, it, expect } from 'vitest';
import { BlastRadius, BlastRadiusResponse } from '@devdigest/shared';
import { buildBlastRadius } from '../src/modules/blast/domain.js';
import type { BlastCallerRow, BlastResult } from '../src/modules/repo-intel/types.js';

const sym = (name: string, file = 'src/h.ts') => ({ name, file, kind: 'function' });
const caller = (
  viaSymbol: string,
  file: string,
  line = 1,
  rank = 1,
  symbol = 'fn',
): BlastCallerRow => ({ viaSymbol, file, line, rank, symbol });
const result = (over: Partial<BlastResult>): BlastResult => ({
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  ...over,
});

describe('buildBlastRadius', () => {
  it('groups flat callers by viaSymbol keeping file/line/name', () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a'), sym('b')],
        callers: [caller('a', 'x.ts', 10, 2, 'fx'), caller('b', 'y.ts', 5, 1, 'fy'), caller('a', 'z.ts', 3, 1, 'fz')],
      }),
    );
    expect(r.downstream.map((d) => d.symbol)).toEqual(['a', 'b']);
    expect(r.downstream[0]!.file).toBe('src/h.ts');
    expect(r.downstream[0]!.callers).toEqual([
      { name: 'fx', file: 'x.ts', line: 10, rank: 2, endpoints: [], crons: [] },
      { name: 'fz', file: 'z.ts', line: 3, rank: 1, endpoints: [], crons: [] },
    ]);
  });

  it("attaches each caller file's own endpoints and crons (graph edges)", () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a')],
        callers: [caller('a', 'x.ts', 10, 2, 'fx'), caller('a', 'z.ts', 3, 1, 'fz')],
        factsByFile: { 'x.ts': { endpoints: ['POST /b', 'GET /a', 'GET /a'], crons: ['*/5 * * * *'] } },
      }),
    );
    expect(r.downstream[0]!.callers.map((c) => [c.name, c.endpoints, c.crons])).toEqual([
      ['fx', ['GET /a', 'POST /b'], ['*/5 * * * *']],
      ['fz', [], []],
    ]);
  });

  it("drops a caller inside the symbol's declaring file", () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a')],
        callers: [caller('a', 'src/h.ts', 2), caller('a', 'x.ts', 3), caller('ghost', 'q.ts')],
      }),
    );
    expect(r.downstream).toHaveLength(1);
    expect(r.downstream[0]!.callers.map((c) => c.file)).toEqual(['x.ts']);
    expect(r.counts.callers).toBe(1);
  });

  it("attributes endpoints/crons only from the group's own caller files", () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a'), sym('b')],
        callers: [caller('a', 'x.ts'), caller('b', 'y.ts')],
        factsByFile: {
          'x.ts': { endpoints: ['GET /x', 'GET /a'], crons: [] },
          'y.ts': { endpoints: ['POST /y'], crons: [] },
        },
        impactedEndpoints: ['GET /x', 'GET /a', 'POST /y', 'GET /nope'],
      }),
    );
    const a = r.downstream.find((d) => d.symbol === 'a')!;
    const b = r.downstream.find((d) => d.symbol === 'b')!;
    expect(a.endpoints_affected).toEqual(['GET /a', 'GET /x']);
    expect(b.endpoints_affected).toEqual(['POST /y']);
    expect(r.counts.endpoints).toBe(3);
  });

  it('keeps crons apart from endpoints', () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a')],
        callers: [caller('a', 'x.ts')],
        factsByFile: { 'x.ts': { endpoints: ['GET /x'], crons: ['0 * * * *'] } },
      }),
    );
    expect(r.downstream[0]!.endpoints_affected).toEqual(['GET /x']);
    expect(r.downstream[0]!.crons_affected).toEqual(['0 * * * *']);
    expect(r.counts).toMatchObject({ endpoints: 1, crons: 1 });
  });

  it('sorts downstream by rank, then caller count, then name', () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('d'), sym('c'), sym('b'), sym('a')],
        callers: [
          caller('d', 'x.ts', 1, 9),
          caller('c', 'x.ts', 1, 5),
          caller('c', 'y.ts', 1, 5),
          caller('b', 'x.ts', 1, 5),
          caller('a', 'x.ts', 1, 5),
        ],
      }),
    );
    // d (rank 9) first; c has 2 callers; then a before b by name.
    expect(r.downstream.map((d) => d.symbol)).toEqual(['d', 'c', 'a', 'b']);
  });

  it('symbols without callers stay in changed_symbols only', () => {
    const r = buildBlastRadius(
      result({ changedSymbols: [sym('a'), sym('lonely')], callers: [caller('a', 'x.ts')] }),
    );
    expect(r.changed_symbols.map((s) => s.name)).toEqual(['a', 'lonely']);
    expect(r.downstream.map((d) => d.symbol)).toEqual(['a']);
  });

  it('counts and summary come from numbers', () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a'), sym('b')],
        callers: [caller('a', 'x.ts', 1), caller('a', 'x.ts', 2), caller('b', 'y.ts')],
        factsByFile: {
          'x.ts': { endpoints: ['GET /x'], crons: ['c1'] },
          'y.ts': { endpoints: ['GET /x', 'GET /y'], crons: [] },
        },
        degraded: false,
      }),
    );
    expect(r.counts).toEqual({ symbols: 2, callers: 3, endpoints: 2, crons: 1 });
    expect(r.summary).toBe('2 changed symbols · 3 callers · 2 endpoints · 1 crons');
  });

  it('passes degraded/reason/indexed_sha through; full → reason null', () => {
    const full = buildBlastRadius(result({ degraded: false, indexedSha: 'abc' }));
    expect(full).toMatchObject({ degraded: false, reason: null, indexed_sha: 'abc' });
    const partial = buildBlastRadius(result({ degraded: true, reason: 'index_partial', indexedSha: 'abc' }));
    expect(partial).toMatchObject({ degraded: true, reason: 'index_partial', indexed_sha: 'abc' });
    expect(partial.summary.endsWith(' · index incomplete (index_partial)')).toBe(true);
    const bare = buildBlastRadius(result({ degraded: true }));
    expect(bare).toMatchObject({ reason: 'no_data', indexed_sha: null });
    expect(buildBlastRadius(result({ indexedSha: '' })).indexed_sha).toBeNull();
  });

  it('does not re-cap callers', () => {
    const callers = Array.from({ length: 25 }, (_, i) => caller('a', `f${i}.ts`, i + 1, 1));
    const r = buildBlastRadius(result({ changedSymbols: [sym('a')], callers }));
    expect(r.downstream[0]!.callers).toHaveLength(25);
    expect(r.counts.callers).toBe(25);
  });

  it('output parses BlastRadius and BlastRadiusResponse', () => {
    const r = buildBlastRadius(
      result({
        changedSymbols: [sym('a')],
        callers: [caller('a', 'x.ts')],
        factsByFile: { 'x.ts': { endpoints: ['GET /x'], crons: [] } },
        degraded: true,
        reason: 'index_partial',
        indexedSha: 'abc',
      }),
    );
    expect(BlastRadiusResponse.safeParse(r).success).toBe(true);
    expect(BlastRadius.safeParse(r).success).toBe(true);
  });
});
