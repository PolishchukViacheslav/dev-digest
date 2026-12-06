import { describe, expect, it } from 'vitest';
import { ONBOARDING_SECTION_TITLES, OnboardingSectionKind, OnboardingSkeletonReason, OnboardingTour } from '@devdigest/shared';
import type { OnboardingAnswer } from '../src/modules/onboarding/domain/answer.js';
import { buildOnboardingInput, type SentFacts } from '../src/modules/onboarding/domain/input.js';
import { buildModelTour, buildSkeletonTour, pickPreModelReason } from '../src/modules/onboarding/domain/tour.js';
import { validateAnswer } from '../src/modules/onboarding/domain/validate.js';

const facts: SentFacts = {
  repo: { fullName: 'acme/api', defaultBranch: 'main', indexedSha: 'abc123', indexStatus: 'full', filesIndexed: 42 },
  clonePresent: true,
  rankedFiles: [
    { path: 'src/server.ts', rank: 9, signatures: ['export function start(): void'] },
    { path: 'src/db.ts', rank: 8, signatures: [] },
  ],
  chains: [['src/server.ts', 'src/routes.ts'], ['src/routes.ts', 'src/db.ts']],
  criticalRows: ['src/server.ts', 'src/routes.ts', 'src/db.ts'],
  endpoints: [],
  crons: [],
  structure: {
    dirs: [{ path: 'src', files: 30 }, { path: 'we`ird\npath', files: 2 }],
    packages: [{ path: '.', files: 42 }],
  },
  manifests: [
    { path: 'package.json', kind: 'package.json', packageManager: 'pnpm', language: 'TypeScript', dependencies: ['zod'] },
    { path: 'go.mod', kind: 'go.mod', packageManager: null, language: 'Go', dependencies: null },
  ],
  run: {
    scripts: [{ dir: '.', name: 'dev', command: 'tsx' }],
    compose: [{ dir: '.', file: 'docker-compose.yml', services: ['db'] }],
    makefiles: [],
    envExamples: ['.env.example'],
    lockfiles: [{ path: 'pnpm-lock.yaml', manager: 'pnpm' }],
  },
  readme: null,
};
const meta = { generatedAt: '2026-12-06T10:00:00.000Z' };
const kinds = OnboardingSectionKind.options;

describe('model tour', () => {
  it('rows stay deterministic; why lines attach only to existing rows (OG-AC6, OG-AC7)', () => {
    const answer: OnboardingAnswer = {
      architecture: { body: 'The API.', diagram: 'flowchart LR\nA-->B' },
      // model order differs, one invented row, one reading row used in the critical section
      critical_paths: [
        { path: 'src/db.ts', why: 'storage' },
        { path: 'src/invented.ts', why: 'nope' },
        { path: 'src/server.ts', why: 'entry' },
      ],
      reading_path: [{ path: 'src/db.ts', why: 'schema' }, { path: 'src/routes.ts', why: 'not a reading row' }],
      run_locally: [{ command: 'pnpm install', cwd: '.', note: null }, { command: 'rm -rf /', cwd: '.', note: 'x' }],
      first_tasks: [{ title: 'Add a test', detail: 'Cover start.', files: ['src/server.ts'] }],
    };
    const tour = buildModelTour(facts, validateAnswer(answer, facts), { ...meta, provider: 'openrouter', model: 'm' });
    expect(OnboardingTour.safeParse(tour).success).toBe(true);
    expect(tour.sections.map((s) => s.kind)).toEqual(kinds);
    expect(tour.sections.map((s) => s.title)).toEqual(kinds.map((k) => ONBOARDING_SECTION_TITLES[k]));
    const [arch, critical, runLocally, reading, tasks] = tour.sections;
    expect(arch!.diagram).toBe('flowchart LR\nA-->B');
    expect(critical!.links.map((l) => [l.path, l.note])).toEqual([['src/server.ts', 'entry'], ['src/routes.ts', null], ['src/db.ts', 'storage']]);
    expect(reading!.links.map((l) => [l.path, l.note])).toEqual([['src/server.ts', null], ['src/db.ts', 'schema']]);
    expect(runLocally!.steps).toEqual([{ command: 'pnpm install', cwd: '.', note: null }]);
    expect(tasks!.tasks).toHaveLength(1);
    expect(tour).toMatchObject({ mode: 'model', skeleton_reason: null, provider: 'openrouter', model: 'm', indexed_sha: 'abc123', files_indexed: 42 });
  });

  it('the validated tour reads the facts the input actually sent', () => {
    const { sent } = buildOnboardingInput(facts);
    expect(buildModelTour(sent, validateAnswer({ architecture: { body: 'b', diagram: null }, critical_paths: [], reading_path: [], run_locally: [], first_tasks: [] }, sent), { ...meta, provider: 'openai', model: 'x' }).sections).toHaveLength(5);
  });
});

describe('skeleton tour (OG-AC10)', () => {
  it('stack + structure body, no diagram, rows without why, skeleton steps, empty tasks; always 5 sections in kind order', () => {
    for (const reason of OnboardingSkeletonReason.options) {
      const tour = buildSkeletonTour(facts, reason, meta);
      expect(OnboardingTour.safeParse(tour).success).toBe(true);
      expect(tour.sections.map((s) => s.kind)).toEqual(kinds);
      expect(tour).toMatchObject({ mode: 'skeleton', skeleton_reason: reason, provider: null, model: null });
      const [arch, critical, runLocally, reading, tasks] = tour.sections;
      expect(arch!.diagram).toBeNull();
      expect(arch!.body).toContain('`package.json` — TypeScript, pnpm');
      expect(arch!.body).toContain('`go.mod` — Go');
      expect(arch!.body).toContain('`src` — 30 files');
      expect(arch!.body).toContain('`weirdpath` — 2 files');
      expect(arch!.body).not.toMatch(/``/);
      expect(critical!.links.map((l) => l.path)).toEqual(['src/server.ts', 'src/routes.ts', 'src/db.ts']);
      expect([...critical!.links, ...reading!.links].every((l) => l.note === null)).toBe(true);
      expect(reading!.links.map((l) => l.path)).toEqual(['src/server.ts', 'src/db.ts']);
      expect(runLocally!.steps.map((s) => s.command)).toEqual(['pnpm install', 'cp .env.example .env', 'docker compose up -d', 'pnpm run dev']);
      expect(tasks!.tasks).toEqual([]);
    }
  });

  it('an empty fact set still yields five sections', () => {
    const empty: SentFacts = { ...facts, rankedFiles: [], chains: [], criticalRows: [], manifests: [], structure: { dirs: [], packages: [] }, run: { scripts: [], compose: [], makefiles: [], envExamples: [], lockfiles: [] } };
    const tour = buildSkeletonTour(empty, 'index_missing', meta);
    expect(tour.sections.map((s) => s.kind)).toEqual(kinds);
    expect(tour.sections[0]!.body).toContain('No manifest was found.');
    expect(OnboardingTour.safeParse(tour).success).toBe(true);
  });
});

describe('pickPreModelReason (OG-AC10)', () => {
  it('precedence: clone → no ranked file → status ≠ full', () => {
    expect(pickPreModelReason({ clonePresent: false, rankedCount: 0, indexStatus: 'failed' })).toBe('clone_missing');
    expect(pickPreModelReason({ clonePresent: true, rankedCount: 0, indexStatus: 'partial' })).toBe('index_missing');
    expect(pickPreModelReason({ clonePresent: true, rankedCount: 3, indexStatus: null })).toBe('index_missing');
    for (const status of ['partial', 'degraded', 'failed']) {
      expect(pickPreModelReason({ clonePresent: true, rankedCount: 3, indexStatus: status })).toBe('index_incomplete');
    }
    expect(pickPreModelReason({ clonePresent: true, rankedCount: 3, indexStatus: 'full' })).toBeNull();
  });
});
