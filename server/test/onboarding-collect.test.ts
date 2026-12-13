import { describe, it, expect } from 'vitest';
import { collectFacts, type CollectRepo } from '../src/modules/onboarding/application/collect-facts.js';
import type { OnboardingCloneReader, OnboardingIndex } from '../src/modules/onboarding/ports.js';

const SENTINEL = 'SENTINEL_SOURCE_BODY';
const repo: CollectRepo = { id: 'r1', fullName: 'o/r', defaultBranch: 'main', clonePath: '/clone' };

interface Rows {
  ranked: Array<{ path: string; rank: number }>;
  facts: Array<{ file: string; endpoints: string[]; crons: string[] }>;
}

function fakeIndex(rows: Rows, chains: string[][] = []): OnboardingIndex {
  return {
    getIndexState: async () =>
      ({ repoId: 'r1', status: 'full', filesIndexed: rows.ranked.length, lastIndexedSha: 'abc1234def' }) as never,
    getRankedFiles: async () => rows.ranked,
    getCriticalPaths: async () => chains,
    getSymbolsInFiles: async (_id, paths) =>
      paths.map((file) => ({ file, name: 'run', kind: 'function', exported: true, startLine: 1, endLine: 2, signature: 'function run()' })),
    getRepoFileFacts: async () => rows.facts,
  };
}

/** In-memory clone: records every read and presence check. */
function fakeClone(files: Record<string, string>, failing: string[] = []) {
  const reads: string[] = [];
  const probes: string[] = [];
  const reader: OnboardingCloneReader = {
    exists: async () => true,
    read: async (_c, rel) => {
      reads.push(rel);
      return failing.includes(rel) ? null : (files[rel] ?? null);
    },
    isFile: async (_c, rel) => {
      probes.push(rel);
      return rel in files;
    },
  };
  return { reader, reads, probes };
}

const FIXED = new Set([
  'package.json', 'pyproject.toml', 'go.mod', 'requirements.txt', 'Cargo.toml', 'pom.xml', 'build.gradle',
  'Gemfile', 'composer.json', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml',
  'Makefile', 'README.md',
]);
const fixedName = (rel: string) => FIXED.has(rel.split('/').pop()!);

const pkg = (extra: object = {}) => JSON.stringify({ scripts: { dev: 'tsx', build: 'tsc' }, dependencies: { zod: '1' }, ...extra });

describe('collectFacts', () => {
  it('only fixed manifest/README/Compose/Makefile names are read, ≤ 10 package dirs; a sentinel in a source file, a lockfile and `.env.example` never appears in the facts', async () => {
    const dirs = Array.from({ length: 15 }, (_, i) => `pkg${String(i).padStart(2, '0')}`);
    const files: Record<string, string> = {
      'package.json': pkg(), 'pnpm-lock.yaml': `lock ${SENTINEL}`, '.env.example': `KEY=${SENTINEL}`,
      'README.md': '# R\nhello\n## More\nx', 'src/main.ts': `export const x = '${SENTINEL}'`,
      'docker-compose.yml': 'services:\n  db:\n    image: p\n',
    };
    for (const d of dirs) files[`${d}/package.json`] = pkg();
    const ranked = [{ path: 'src/main.ts', rank: 5 }, ...dirs.map((d) => ({ path: `${d}/index.ts`, rank: 1 }))];
    const { reader, reads, probes } = fakeClone(files);
    const facts = await collectFacts(repo, { index: fakeIndex({ ranked, facts: [] }), clone: reader, now: () => 0 });

    expect(reads.every(fixedName)).toBe(true);
    expect(new Set(reads.map((r) => r.split('/').slice(0, -1).join('/'))).size).toBeLessThanOrEqual(10);
    expect(probes.filter((p) => p.endsWith('.env.example') || p.endsWith('pnpm-lock.yaml')).length).toBeGreaterThan(0);
    expect(reads.some((r) => r.endsWith('.env.example') || r.endsWith('pnpm-lock.yaml') || r.endsWith('.ts'))).toBe(false);
    expect(JSON.stringify(facts)).not.toContain(SENTINEL);
    expect(facts.run.lockfiles[0]).toEqual({ path: 'pnpm-lock.yaml', manager: 'pnpm' });
    expect(facts.run.envExamples).toEqual(['.env.example']);
    expect(facts.manifests[0]).toMatchObject({ path: 'package.json', packageManager: 'pnpm', dependencies: ['zod'] });
    expect(facts.manifests.length).toBeLessThanOrEqual(10);
    expect(facts.readme).toBe('# R\nhello');
    expect(facts.repo).toMatchObject({ indexedSha: 'abc1234def', indexStatus: 'full' });
  });

  it('finds a package at depth 3 and reads its manifest facts (python and other formats)', async () => {
    const files = {
      'apps/api/svc/package.json': pkg({ devDependencies: { typescript: '5' } }),
      'apps/api/svc/Makefile': 'build:\n\ttsc\n',
      'tools/py/pyproject.toml': '[project]\ndependencies = ["fastapi>=1"]\n',
      'tools/rs/Cargo.toml': '[package]\nname="x"\n',
    };
    const ranked = ['apps/api/svc/a.ts', 'tools/py/a.py', 'tools/rs/a.rs'].map((path) => ({ path, rank: 1 }));
    const { reader } = fakeClone(files);
    const facts = await collectFacts(repo, { index: fakeIndex({ ranked, facts: [] }), clone: reader, now: () => 0 });
    const byPath = Object.fromEntries(facts.manifests.map((m) => [m.path, m]));
    expect(byPath['apps/api/svc/package.json']).toMatchObject({ language: 'TypeScript', dependencies: ['typescript', 'zod'] });
    expect(byPath['tools/py/pyproject.toml']).toMatchObject({ language: 'Python', dependencies: ['fastapi'] });
    expect(byPath['tools/rs/Cargo.toml']?.dependencies).toBeNull(); // "dependencies not read", not []
    expect(facts.run.scripts.map((s) => `${s.dir}:${s.name}`)).toEqual(['apps/api/svc:build', 'apps/api/svc:dev']);
    expect(facts.run.makefiles).toEqual([{ dir: 'apps/api/svc', file: 'apps/api/svc/Makefile', targets: ['build'] }]);
    expect(facts.structure.packages.map((p) => p.path)).toContain('apps/api/svc');
  });

  it('shuffled index rows give deep-equal facts', async () => {
    const ranked = Array.from({ length: 30 }, (_, i) => ({ path: `src/m${i % 7}/f${i}.ts`, rank: i % 4 }));
    const factRows = [
      { file: 'src/m1/f1.ts', endpoints: ['POST /b', 'GET /a'], crons: ['5 * * * *'] },
      { file: 'src/m2/f2.ts', endpoints: ['GET /c', 'GET /a'], crons: [] },
      { file: 'src/m0/f0.ts', endpoints: [], crons: ['1 * * * *', '0 * * * *'] },
    ];
    const files = { 'package.json': pkg(), 'server/package.json': pkg() };
    const run = async (r: Rows) =>
      collectFacts(repo, { index: fakeIndex(r, [['src/m1/f1.ts', 'src/m2/f2.ts']]), clone: fakeClone(files).reader, now: () => 7 });
    const a = await run({ ranked, facts: factRows });
    const b = await run({
      ranked: [...ranked].reverse(),
      facts: [...factRows].reverse().map((f) => ({ ...f, endpoints: [...f.endpoints].reverse(), crons: [...f.crons].reverse() })),
    });
    expect(b).toEqual(a);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('no clone → index facts only; one failed read omits only that fact', async () => {
    const ranked = [{ path: 'a/x.ts', rank: 2 }, { path: 'b/y.ts', rank: 1 }];
    const none = await collectFacts({ ...repo, clonePath: null }, { index: fakeIndex({ ranked, facts: [] }), clone: fakeClone({}).reader, now: () => 0 });
    expect(none.clonePresent).toBe(false);
    expect(none.manifests).toEqual([]);
    expect(none.run).toEqual({ scripts: [], compose: [], makefiles: [], envExamples: [], lockfiles: [] });
    expect(none.readme).toBeNull();
    expect(none.rankedFiles.map((r) => r.path)).toEqual(['a/x.ts', 'b/y.ts']);
    expect(none.rankedFiles[0]?.signatures).toEqual(['function run()']);

    const files = { 'a/package.json': pkg(), 'b/package.json': pkg(), 'README.md': '# T\nbody' };
    const { reader } = fakeClone(files, ['a/package.json']);
    const some = await collectFacts(repo, { index: fakeIndex({ ranked, facts: [] }), clone: reader, now: () => 0 });
    expect(some.manifests.map((m) => m.path)).toEqual(['b/package.json']);
    expect(some.readme).toBe('# T\nbody');
    expect(some.run.scripts.every((s) => s.dir === 'b')).toBe(true);
  });
});
