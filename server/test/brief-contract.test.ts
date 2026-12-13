import { describe, expect, it } from 'vitest';
import { PrBriefState } from '@devdigest/shared';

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
const state = (r: unknown) => ({ pr_id: 'p', current_head_sha: 'abc', stale: false, record: r });

describe('brief contract', () => {
  it('PrBriefState parses a full record and rejects focus line 0, reason > 200 and summary > 600 (PB-AC12)', () => {
    expect(PrBriefState.safeParse(state(record)).success).toBe(true);
    expect(PrBriefState.safeParse(state(null)).success).toBe(true);
    const focus = (o: object) => ({ ...record, review_focus: [{ ...record.review_focus[0], ...o }] });
    expect(PrBriefState.safeParse(state(focus({ line: 0 }))).success).toBe(false);
    expect(PrBriefState.safeParse(state(focus({ reason: 'x'.repeat(201) }))).success).toBe(false);
    expect(PrBriefState.safeParse(state({ ...record, summary: 'x'.repeat(601) })).success).toBe(false);
  });
});
