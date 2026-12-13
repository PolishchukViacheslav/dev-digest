import { describe, expect, it } from 'vitest';
import { OnboardingTourState } from '@devdigest/shared';

const titles = {
  architecture: 'Architecture overview',
  critical_paths: 'Critical paths',
  run_locally: 'How to run locally',
  reading_path: 'Guided reading path',
  first_tasks: 'First tasks',
} as const;

const sections = (over: Record<string, object> = {}) =>
  (Object.keys(titles) as (keyof typeof titles)[]).map((kind) => ({
    kind,
    title: titles[kind],
    body: '',
    diagram: null,
    links: [],
    steps: [],
    tasks: [],
    ...over[kind],
  }));

const base = {
  indexed_sha: 'abc',
  files_indexed: 10,
  generated_at: '2026-12-06T10:00:00.000Z',
};
const modelTour = (o: object = {}, s = sections()) => ({
  sections: s,
  ...base,
  mode: 'model',
  skeleton_reason: null,
  provider: 'openrouter',
  model: 'm',
  ...o,
});
const skeletonTour = (o: object = {}) => ({
  sections: sections(),
  ...base,
  mode: 'skeleton',
  skeleton_reason: 'model_failed',
  provider: null,
  model: null,
  ...o,
});
const state = (tour: unknown, o: object = {}) => ({
  repo_id: 'r',
  current_indexed_sha: 'abc',
  stale: false,
  tour,
  not_replaced_reason: null,
  ...o,
});
const ok = (v: unknown) => OnboardingTourState.safeParse(v).success;

describe('onboarding contract', () => {
  it('OnboardingTourState parses a model tour and a skeleton tour; rejects mode/reason mismatch, note > 160, a task with 0 files and an unknown kind (OG-AC19)', () => {
    expect(ok(state(modelTour()))).toBe(true);
    expect(ok(state(skeletonTour()))).toBe(true);
    expect(ok(state(null, { not_replaced_reason: 'model_failed' }))).toBe(true);

    // mode / reason / provider / model mismatches
    expect(ok(state(modelTour({ skeleton_reason: 'model_failed' })))).toBe(false);
    expect(ok(state(skeletonTour({ skeleton_reason: null })))).toBe(false);
    expect(ok(state(skeletonTour({ provider: 'openai' })))).toBe(false);
    expect(ok(state(modelTour({ provider: null })))).toBe(false);
    expect(ok(state(modelTour({ model: null })))).toBe(false);

    // note > 160
    const link = (note: string) => ({ label: 'a', path: 'src/a.ts', note });
    const withLinks = (note: string) =>
      modelTour({}, sections({ critical_paths: { links: [link(note)] } }));
    expect(ok(state(withLinks('x'.repeat(160))))).toBe(true);
    expect(ok(state(withLinks('x'.repeat(161))))).toBe(false);

    // a task with 0 files
    const withTask = (files: string[]) =>
      modelTour({}, sections({ first_tasks: { tasks: [{ title: 't', detail: 'd', files }] } }));
    expect(ok(state(withTask(['src/a.ts'])))).toBe(true);
    expect(ok(state(withTask([])))).toBe(false);
    expect(ok(state(withTask(Array(6).fill('src/a.ts'))))).toBe(false);

    // unknown kind, and a title that is not the fixed one for its kind
    const bad = sections();
    expect(ok(state(modelTour({}, [{ ...bad[0]!, kind: 'overview' }, ...bad.slice(1)])))).toBe(false);
    expect(ok(state(modelTour({}, [{ ...bad[0]!, title: 'Whatever' }, ...bad.slice(1)])))).toBe(false);
  });
});
