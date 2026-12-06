import { describe, expect, it } from 'vitest';
import { ONBOARDING_SECTION_TITLES } from '@devdigest/shared';
import { toTour } from '../src/modules/onboarding/mapper.js';

const kinds = ['architecture', 'critical_paths', 'run_locally', 'reading_path', 'first_tasks'] as const;
const tour = {
  sections: kinds.map((kind) => ({ kind, title: ONBOARDING_SECTION_TITLES[kind], body: '', diagram: null, links: [], steps: [], tasks: [] })),
  indexed_sha: 'abc',
  files_indexed: 3,
  generated_at: '2026-12-06T10:00:00.000Z',
  mode: 'skeleton',
  skeleton_reason: 'model_failed',
  provider: null,
  model: null,
};

describe('onboarding mapper', () => {
  it('older JSON shape → null (empty state)', () => {
    expect(toTour(tour)?.indexed_sha).toBe('abc');
    expect(toTour({ ...tour, mode: 'model' })).toBeNull();
    expect(toTour({ sections: 'old' })).toBeNull();
    expect(toTour({})).toBeNull();
    expect(toTour(null)).toBeNull();
    expect(toTour('x')).toBeNull();
  });
});
