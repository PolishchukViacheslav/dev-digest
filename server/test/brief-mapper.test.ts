import { describe, expect, it } from 'vitest';
import { toBriefRecord } from '../src/modules/brief/mapper.js';

const record = {
  summary: 'Adds the brief contract.',
  intent: null,
  blast: null,
  risks: { risks: [] },
  history: { history: [] },
  review_focus: [{ file: 'src/a.ts', line: 3, reason: 'new branch' }],
  head_sha: 'abc',
  generated_at: '2026-12-06T10:00:00.000Z',
  provider: 'openrouter',
  model: 'm',
  inputs: [{ kind: 'intent', status: 'used', detail: null }],
};

describe('brief mapper', () => {
  it('stored JSON in an older shape maps to null (empty state)', () => {
    expect(toBriefRecord(record)?.head_sha).toBe('abc');
    expect(toBriefRecord({ summary: 'old', risks: ['a string list'] })).toBeNull();
    expect(toBriefRecord({})).toBeNull();
    expect(toBriefRecord(null)).toBeNull();
    expect(toBriefRecord('not json object')).toBeNull();
  });
});
