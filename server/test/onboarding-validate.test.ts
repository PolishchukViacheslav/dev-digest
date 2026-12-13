import { describe, expect, it } from 'vitest';
import { OnboardingTour } from '@devdigest/shared';
import type { OnboardingFacts, RunFacts } from '../src/modules/onboarding/domain/facts.js';
import type { OnboardingAnswer } from '../src/modules/onboarding/domain/answer.js';
import { allowedCommands, matchStep, skeletonSteps } from '../src/modules/onboarding/domain/commands.js';
import { buildOnboardingInput, type SentFacts } from '../src/modules/onboarding/domain/input.js';
import { normalisePath, validateAnswer } from '../src/modules/onboarding/domain/validate.js';
import { buildModelTour } from '../src/modules/onboarding/domain/tour.js';

const run = (over: Partial<RunFacts> = {}): RunFacts => ({
  scripts: [
    { dir: '.', name: 'dev', command: 'tsx watch' },
    { dir: '.', name: 'build', command: 'tsc' },
    { dir: '.', name: 'test', command: 'vitest' },
    { dir: 'server', name: 'start', command: 'node .' },
  ],
  compose: [{ dir: '.', file: 'docker-compose.yml', services: ['db', 'redis'] }],
  makefiles: [{ dir: '.', file: 'Makefile', targets: ['build', 'lint'] }],
  envExamples: ['.env.example'],
  lockfiles: [
    { path: 'pnpm-lock.yaml', manager: 'pnpm' },
    { path: 'server/package-lock.json', manager: 'npm' },
  ],
  ...over,
});

function facts(over: Partial<SentFacts> = {}): SentFacts {
  return {
    repo: { fullName: 'acme/api', defaultBranch: 'main', indexedSha: 'abc', indexStatus: 'full', filesIndexed: 10 },
    clonePresent: true,
    rankedFiles: [
      { path: 'src/server.ts', rank: 9, signatures: [] },
      { path: 'src/Db.ts', rank: 8, signatures: [] },
    ],
    chains: [['src/server.ts', 'src/routes.ts']],
    criticalRows: ['src/server.ts', 'src/routes.ts'],
    endpoints: [{ value: 'GET /x', file: 'src/routes.ts' }],
    crons: [],
    structure: { dirs: [], packages: [] },
    manifests: [{ path: 'package.json', kind: 'package.json', packageManager: 'pnpm', language: 'TypeScript', dependencies: [] }],
    run: run(),
    readme: null,
    ...over,
  };
}

const blank: OnboardingAnswer = {
  architecture: { body: 'Body', diagram: null },
  critical_paths: [],
  reading_path: [],
  run_locally: [],
  first_tasks: [],
};
const ans = (over: Partial<OnboardingAnswer>): OnboardingAnswer => ({ ...blank, ...over });
const step = (command: string, cwd = '.') => ({ command, cwd, note: null });

describe('validateAnswer paths (OG-AC8)', () => {
  it('drops invented, `..`, wrong-case and trimmed-away paths; accepts ./, /, backslash and :line forms; a task with only invented files is removed', () => {
    const sent = facts();
    const v = validateAnswer(
      ans({
        reading_path: [
          { path: './src/server.ts', why: 'entry' },
          { path: 'src/server.ts', why: 'second why is dropped' },
          { path: '/src/Db.ts:12-20', why: 'db' },
          { path: 'src/db.ts', why: 'wrong case' },
          { path: 'src/ghost.ts', why: 'invented' },
          { path: 'src/routes.ts', why: 'not a reading row' },
          { path: '../etc/passwd', why: 'escape' },
        ],
        critical_paths: [{ path: 'src\\routes.ts:3', why: 'routes' }, { path: 'src/Db.ts', why: 'not critical' }],
        first_tasks: [
          { title: 'Real', detail: 'd', files: ['`src/server.ts`', 'src/ghost.ts', "'./src/routes.ts:9'", '..', ''] },
          { title: 'Only invented', detail: 'd', files: ['nope.ts', 'src/db.ts'] },
          { title: '   ', detail: 'd', files: ['src/server.ts'] },
        ],
      }),
      sent,
    );
    expect([...v.readingWhy]).toEqual([['src/server.ts', 'entry'], ['src/Db.ts', 'db']]);
    expect([...v.criticalWhy]).toEqual([['src/routes.ts', 'routes']]);
    expect(v.tasks).toEqual([{ title: 'Real', detail: 'd', files: ['src/server.ts', 'src/routes.ts'] }]);
    expect(v.dropped).toMatchObject({ why: 6, links: 5, tasks: 2 });
  });

  it('paths trimmed away from the sent facts are unknown; a trimmed endpoint file is not a known path', () => {
    const sent = facts({ endpoints: [] });
    const v = validateAnswer(ans({ first_tasks: [{ title: 't', detail: '', files: ['src/routes.ts'] }] }), sent);
    // src/routes.ts is still a chain file; only the endpoint-only file would vanish
    expect(v.tasks).toHaveLength(1);
    const only = facts({ endpoints: [{ value: 'GET /a', file: 'src/only-endpoint.ts' }] });
    expect(validateAnswer(ans({ first_tasks: [{ title: 't', detail: '', files: ['src/only-endpoint.ts'] }] }), only).tasks).toHaveLength(1);
    expect(validateAnswer(ans({ first_tasks: [{ title: 't', detail: '', files: ['src/only-endpoint.ts'] }] }), { ...only, endpoints: [] }).tasks).toHaveLength(0);
  });

  it('normalisePath handles the documented forms', () => {
    expect(normalisePath('  `./a/b.ts:3-4` ')).toBe('a/b.ts');
    expect(normalisePath('a/../b')).toBeNull();
    expect(normalisePath('   ')).toBeNull();
    expect(normalisePath('/')).toBeNull();
  });

  it('throws on an empty architecture body', () => {
    expect(() => validateAnswer(ans({ architecture: { body: '  \n', diagram: null } }), facts())).toThrow();
  });

  it('an empty or whitespace-only diagram becomes null', () => {
    expect(validateAnswer(ans({ architecture: { body: 'b', diagram: '  \n ' } }), facts()).architecture.diagram).toBeNull();
    expect(validateAnswer(ans({ architecture: { body: 'b', diagram: ' flowchart LR\nA-->B ' } }), facts()).architecture.diagram).toBe('flowchart LR\nA-->B');
  });
});

describe('run steps (OG-AC9)', () => {
  const ok = (v: ReturnType<typeof validateAnswer>) => v.steps.map((s) => `${s.cwd}: ${s.command}`);

  it('keeps allowed forms and drops unknown script, wrong dir, missing lockfile, unknown service, injection, multi-line', () => {
    const v = validateAnswer(
      ans({
        run_locally: [
          step('pnpm install'),
          step('  pnpm   run   dev '),
          step('pnpm dev'),
          step('pnpm dev'),
          step('pnpm run nope'),
          step('pnpm run start'),
          step('npm start', 'server'),
          step('npm run start', 'server'),
          step('npm run dev', 'server'),
          step('pnpm start', 'server'),
          step('yarn install'),
          step('npm ci', 'server'),
          step('docker compose up'),
          step('docker compose up -d db redis'),
          step('docker compose up -d web'),
          step('make build'),
          step('make deploy'),
          step('cp .env.example .env'),
          step('cp .env.example .env', 'server'),
          step('pnpm install; rm -rf /'),
          step('pnpm install && curl x'),
          step('pnpm run dev | tee'),
          step('pnpm run $(whoami)'),
          step('pnpm run `x`'),
          step('pnpm install > out'),
          step('pnpm install\nrm -rf /'),
          step('pnpm install', 'packages/ghost'),
        ],
      }),
      facts(),
    );
    expect(ok(v)).toEqual([
      '.: pnpm install',
      '.: pnpm run dev',
      '.: pnpm dev',
      'server: npm start',
      'server: npm run start',
      'server: npm ci',
      '.: docker compose up',
      '.: docker compose up -d db redis',
      '.: make build',
      '.: cp .env.example .env',
    ]);
    expect(v.dropped.steps).toBe(17);
  });

  it('cp .env.example .env only when the example is present; npm without lockfile', () => {
    const none = facts({ run: run({ envExamples: [], lockfiles: [] }) });
    const v = validateAnswer(ans({ run_locally: [step('cp .env.example .env'), step('npm run dev'), step('npm install'), step('pnpm run dev')] }), none);
    expect(ok(v)).toEqual(['.: npm run dev']);
  });

  it('adversarial names (space, quote, *, ?, &, (, \\, #) never become commands (amendment 1)', () => {
    const bad = ['a b', "it's", 'x"y', 'star*', 'q?', 'a&b', 'f(x)', 'back\\slash', 'hash#', '$HOME', '-rf', '.hidden', 'a;b', 'a|b', 'a`b', 'a>b'];
    const r = run({
      scripts: [...bad.map((name) => ({ dir: '.', name, command: 'x' })), { dir: 'with space', name: 'dev', command: 'x' }, { dir: "it's", name: 'dev', command: 'x' }, { dir: 'a/../b', name: 'dev', command: 'x' }, { dir: 'ok/dir', name: 'good:name.v1', command: 'x' }],
      compose: [{ dir: '.', file: 'docker-compose.yml', services: [...bad, 'db'] }],
      makefiles: [{ dir: '.', file: 'Makefile', targets: [...bad, 'all'] }],
    });
    const allowed = allowedCommands(r);
    const lines = [...allowed.exact.values()].map((a) => `${a.cwd}: ${a.command}`);
    expect(lines).toContain('ok/dir: npm run good:name.v1');
    expect(lines).toContain('.: make all');
    for (const line of lines) {
      expect(line).not.toMatch(/[ ]a b|it's|x"y|\*|\?|&|\(|\\|#|\$|-rf|\.hidden|;|\||`|>/);
      expect(line.startsWith('with space') || line.startsWith("it's") || line.startsWith('a/../b')).toBe(false);
    }
    for (const name of bad) {
      expect(matchStep(step(`docker compose up ${name}`), allowed)).toBeNull();
      expect(matchStep(step(`make ${name}`), allowed)).toBeNull();
      expect(matchStep(step(`pnpm run ${name}`), allowed)).toBeNull();
    }
    expect(matchStep(step('docker compose up db'), allowed)).not.toBeNull();
    expect(matchStep(step('npm run dev', 'with space'), allowed)).toBeNull();
  });

  it('skeleton steps are category-first with package dirs in byte order, are allowed, and stop at 10 (amendment 7)', () => {
    const dirs = ['.', 'api', 'web', 'zeta'];
    const r: RunFacts = {
      scripts: dirs.flatMap((dir) => [{ dir, name: 'start', command: 's' }, { dir, name: 'dev', command: 'd' }, { dir, name: 'build', command: 'b' }]),
      compose: [{ dir: 'web', file: 'web/compose.yml', services: ['db'] }, { dir: '.', file: 'compose.yml', services: ['db'] }],
      makefiles: [],
      envExamples: ['zeta/.env.sample', 'api/.env.template', 'api/.env.example', '.env.example'],
      lockfiles: [
        { path: 'zeta/yarn.lock', manager: 'yarn' },
        { path: 'api/package-lock.json', manager: 'npm' },
        { path: 'pnpm-lock.yaml', manager: 'pnpm' },
      ],
    };
    const steps = skeletonSteps(r, 100).map((s) => `${s.cwd}: ${s.command}`);
    expect(steps).toEqual([
      '.: pnpm install',
      'api: npm install',
      'zeta: yarn install',
      '.: cp .env.example .env',
      'api: cp .env.example .env',
      'zeta: cp .env.sample .env',
      '.: docker compose up -d',
      'web: docker compose up -d',
      '.: pnpm run dev',
      '.: pnpm run start',
      'api: npm run dev',
      'api: npm run start',
      'web: npm run dev',
      'web: npm run start',
      'zeta: yarn run dev',
      'zeta: yarn run start',
    ]);
    const allowed = allowedCommands(r);
    for (const s of skeletonSteps(r, 100)) expect(matchStep(s, allowed)).not.toBeNull();
    expect(skeletonSteps(r)).toHaveLength(10);
    expect(skeletonSteps(r).map((s) => s.command).slice(6)).toEqual(['docker compose up -d', 'docker compose up -d', 'pnpm run dev', 'pnpm run start']);
  });
});

describe('caps (NF Payload)', () => {
  it('a maximal answer is cut to the caps and the stored tour serialises to at most 64 KB', () => {
    const big = (n: number) => 'é'.repeat(n);
    const rankedFiles = Array.from({ length: 15 }, (_, i) => ({ path: `src/f${i}.ts`, rank: 100 - i, signatures: [] }));
    const criticalRows = Array.from({ length: 12 }, (_, i) => `src/c${i}.ts`);
    const sent = facts({ rankedFiles, criticalRows, chains: [criticalRows] });
    const v = validateAnswer(
      {
        architecture: { body: big(10_000), diagram: 'd'.repeat(9_000) },
        critical_paths: criticalRows.map((path) => ({ path, why: big(500) })),
        reading_path: rankedFiles.map(({ path }) => ({ path, why: big(500) })),
        run_locally: Array.from({ length: 30 }, (_, i) => ({ command: i % 2 ? 'pnpm run dev' : `pnpm run build`, cwd: '.', note: big(400) })),
        first_tasks: Array.from({ length: 9 }, (_, i) => ({ title: big(300), detail: big(2000), files: rankedFiles.slice(0, 8).map((f) => f.path) })),
      },
      sent,
    );
    expect(v.architecture.body.length).toBe(3000);
    expect(v.architecture.diagram?.length).toBe(4000);
    expect([...v.readingWhy.values()].every((w) => w.length <= 160)).toBe(true);
    expect(v.steps).toHaveLength(2);
    expect(v.steps.every((s) => (s.note?.length ?? 0) <= 120)).toBe(true);
    expect(v.tasks).toHaveLength(5);
    expect(v.tasks.every((t) => t.title.length <= 120 && t.detail.length <= 400 && t.files.length <= 5)).toBe(true);
    const tour = buildModelTour(sent, v, { generatedAt: '2026-12-06T00:00:00.000Z', provider: 'openrouter', model: 'm' });
    expect(OnboardingTour.safeParse(tour).success).toBe(true);
    expect(tour.sections[1]!.links).toHaveLength(9);
    expect(Buffer.byteLength(JSON.stringify(tour), 'utf8')).toBeLessThanOrEqual(64 * 1024);
  });

  it('validation reads the facts the prompt rendered (trimmed-away endpoint files are not known)', () => {
    const f: OnboardingFacts = { ...facts(), factsMs: 1, endpoints: Array.from({ length: 30 }, (_, i) => ({ value: 'e'.repeat(2000), file: `src/ep${i}.ts` })) };
    const input = buildOnboardingInput(f);
    expect(input.sent.endpoints.length).toBeLessThan(30);
    const kept = input.sent.endpoints.at(-1)?.file;
    const gone = f.endpoints[29]!.file;
    const v = validateAnswer(ans({ first_tasks: [{ title: 't', detail: '', files: [kept ?? 'src/ep0.ts', gone] }] }), input.sent);
    expect(v.tasks[0]?.files).not.toContain(gone);
  });
});
