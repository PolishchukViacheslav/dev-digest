import { describe, it, expect } from 'vitest';
import {
  buildStructure,
  deriveChains,
  exclusionClass,
  selectEndpointsAndCrons,
  selectPackageDirs,
  selectReadingPath,
  selectScripts,
  selectSignatures,
  type ScriptFact,
} from '../src/modules/onboarding/domain/facts.js';

describe('onboarding facts (pure)', () => {
  it('reading path excludes test, config, .d.ts, migration, fixture, *.generated.* and __generated__/ files, orders by rank desc then path byte order, caps at 15, identical across runs', () => {
    const junk = [
      'src/a.test.ts', 'src/a.spec.tsx', 'test/helper.ts', 'tests/x.ts', 'src/__tests__/y.ts',
      'vite.config.ts', 'tsconfig.json', 'package.json', 'src/types.d.ts',
      'db/migrations/0001.sql', 'src/fixtures/f.ts', 'src/__fixtures__/f.ts',
      'src/api.generated.ts', 'src/__generated__/m.ts',
    ];
    for (const p of junk) expect(exclusionClass(p), p).not.toBeNull();
    expect(exclusionClass('src/service.ts')).toBeNull();

    const good = Array.from({ length: 20 }, (_, i) => ({ path: `src/f${String(i).padStart(2, '0')}.ts`, rank: i < 5 ? 9 : 1 }));
    const rows = [...junk.map((path) => ({ path, rank: 100 })), ...good];
    const a = selectReadingPath(rows);
    const b = selectReadingPath([...rows].reverse());
    expect(a).toEqual(b);
    expect(a).toHaveLength(15);
    expect(a.slice(0, 5).map((r) => r.path)).toEqual(['src/f00.ts', 'src/f01.ts', 'src/f02.ts', 'src/f03.ts', 'src/f04.ts']);
    expect(a.some((r) => junk.includes(r.path))).toBe(false);
    // byte order: uppercase before lowercase on equal rank
    expect(selectReadingPath([{ path: 'src/b.ts', rank: 1 }, { path: 'src/B.ts', rank: 1 }]).map((r) => r.path)).toEqual(['src/B.ts', 'src/b.ts']);
  });

  it('signatures: exported only, by start line then name, ≤ 5, ≤ 120 chars', () => {
    const sym = (name: string, startLine: number, exported = true, signature: string | null = `fn ${name}()`) => ({ name, startLine, exported, signature });
    const out = selectSignatures([
      sym('z', 1), sym('a', 1), sym('hidden', 2, false), sym('none', 3, true, null),
      sym('c', 4), sym('d', 5), sym('e', 6), sym('f', 7),
      sym('long', 0, true, 'x'.repeat(300)),
    ]);
    expect(out).toHaveLength(5);
    expect(out[0]).toHaveLength(120);
    expect(out.slice(1)).toEqual(['fn a()', 'fn z()', 'fn c()', 'fn d()']);
  });

  it('critical rows are the distinct files of ≤ 3 chains in chain order; overlapping chains; no edges → []', () => {
    expect(deriveChains([])).toEqual({ chains: [], criticalRows: [] });
    const r = deriveChains([['a', 'b', 'c'], ['d', 'b'], ['e', 'c', 'f'], ['g', 'h']]);
    expect(r.chains).toHaveLength(3);
    expect(r.criticalRows).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('endpoints and crons: byte-sorted inside a file, files by rank then path, capped; shuffled input is identical', () => {
    const rank = new Map([['hi.ts', 9], ['b.ts', 1], ['a.ts', 1]]);
    const rows = [
      { file: 'b.ts', endpoints: ['GET /b2', 'GET /b1'], crons: [] },
      { file: 'hi.ts', endpoints: ['POST /z', 'GET /y', 'GET /y'], crons: ['0 1 * * *', '0 0 * * *'] },
      { file: 'a.ts', endpoints: ['GET /a'], crons: [] },
    ];
    const r = selectEndpointsAndCrons(rows, rank);
    expect(r.endpoints.map((e) => `${e.file}:${e.value}`)).toEqual([
      'hi.ts:GET /y', 'hi.ts:POST /z', 'a.ts:GET /a', 'b.ts:GET /b1', 'b.ts:GET /b2',
    ]);
    expect(r.crons.map((c) => c.value)).toEqual(['0 0 * * *', '0 1 * * *']);
    expect(selectEndpointsAndCrons([...rows].reverse().map((x) => ({ ...x, endpoints: [...x.endpoints].reverse() })), rank)).toEqual(r);
    const many = [{ file: 'x.ts', endpoints: Array.from({ length: 50 }, (_, i) => `GET /${String(i).padStart(2, '0')}`), crons: Array.from({ length: 20 }, (_, i) => `${i} * * * *`) }];
    const capped = selectEndpointsAndCrons(many, new Map());
    expect([capped.endpoints.length, capped.crons.length]).toEqual([30, 10]);
  });

  it('package dirs: root first, then most indexed files, ties by byte order, ≤ 10, any depth', () => {
    const paths = [
      ...Array.from({ length: 3 }, (_, i) => `a/b/c/f${i}.ts`),
      'x/f.ts', 'y/f.ts', 'z/deep/er/f.ts',
    ];
    const dirs = selectPackageDirs(['a/b/c', 'x', 'y', 'z/deep/er'], paths);
    expect(dirs).toEqual(['.', 'a/b/c', 'x', 'y', 'z/deep/er']);
    const many = Array.from({ length: 30 }, (_, i) => `p${String(i).padStart(2, '0')}`);
    const sel = selectPackageDirs(many, many.map((d) => `${d}/f.ts`));
    expect(sel).toHaveLength(10);
    expect(sel.slice(0, 3)).toEqual(['.', 'p00', 'p01']);
  });

  it('structure: top-level dirs by count then byte order; packages with counts', () => {
    const paths = ['b/1.ts', 'b/2.ts', 'a/1.ts', 'c/1.ts', 'root.ts', 'b/s/1.ts'];
    const s = buildStructure(paths, ['.', 'b/s', 'b']);
    expect(s.dirs).toEqual([{ path: 'b', files: 3 }, { path: 'a', files: 1 }, { path: 'c', files: 1 }]);
    expect(s.packages).toEqual([{ path: '.', files: 6 }, { path: 'b', files: 3 }, { path: 'b/s', files: 1 }]);
  });

  it('scripts: priority names per dir first, then (dir, name) order, ≤ 20, commands cut to 200 chars', () => {
    const mk = (dir: string, name: string, command = 'x'): ScriptFact => ({ dir, name, command });
    const all = [
      ...Array.from({ length: 25 }, (_, i) => mk('.', `s${String(i).padStart(2, '0')}`)),
      mk('server', 'dev', 'y'.repeat(300)), mk('server', 'test'), mk('server', 'zzz'),
    ];
    const r = selectScripts(all);
    expect(r).toHaveLength(20);
    expect(r.filter((s) => s.dir === 'server').map((s) => s.name)).toEqual(['dev', 'test']);
    expect(r.find((s) => s.name === 'dev')?.command).toHaveLength(200);
    expect(r.filter((s) => s.dir === '.')).toHaveLength(18);
    expect(selectScripts([...all].reverse())).toEqual(r);
  });
});
