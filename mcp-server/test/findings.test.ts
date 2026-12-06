import { describe, expect, it } from 'vitest';
import { countFindings, pickReview, shapeFindings } from '../src/core/findings.js';
import { finding, review } from './fixtures.js';

describe('pickReview', () => {
  const reviews = [
    review({ id: 'old', run_id: 'r1', agent_id: 'a-sec', created_at: '2026-12-01T00:00:00Z' }),
    review({ id: 'new', run_id: 'r2', agent_id: 'a-sec', created_at: '2026-12-05T00:00:00Z' }),
    review({ id: 'gen', run_id: 'r3', agent_id: 'a-gen', created_at: '2026-12-06T00:00:00Z' }),
  ];
  it('prefers the exact run', () => expect(pickReview(reviews, { runId: 'r1', agentId: 'a-gen' })?.id).toBe('old'));
  it("takes the agent's latest review", () => expect(pickReview(reviews, { agentId: 'a-sec' })?.id).toBe('new'));
  it('takes the latest review of anyone without filters', () => expect(pickReview(reviews, {})?.id).toBe('gen'));
});

describe('shapeFindings', () => {
  const r = review({
    findings: [
      finding({ id: 's', severity: 'SUGGESTION', file: 'z.ts' }),
      finding({ id: 'w', severity: 'WARNING', file: 'b.ts', start_line: 5, end_line: 9 }),
      finding({ id: 'c', severity: 'CRITICAL', file: 'c.ts', rationale: 'x'.repeat(1000) }),
      finding({ id: 'd', severity: 'CRITICAL', file: 'a.ts', dismissed_at: '2026-12-06T00:00:00Z' }),
    ],
  });

  it('orders by severity, skips dismissed findings and clips explanations', () => {
    const { findings } = shapeFindings(r, { minSeverity: 'SUGGESTION', limit: 10 });
    expect(findings.map((f) => f.severity)).toEqual(['CRITICAL', 'WARNING', 'SUGGESTION']);
    expect(findings[0]?.explanation.length).toBeLessThanOrEqual(280);
    expect(findings[1]?.lines).toBe('5-9');
  });

  it('filters by min severity and reports what the limit cut', () => {
    expect(shapeFindings(r, { minSeverity: 'CRITICAL', limit: 10 }).findings).toHaveLength(1);
    expect(shapeFindings(r, { minSeverity: 'SUGGESTION', limit: 1 }).omitted).toBe(2);
  });

  it('counts only live findings', () => {
    expect(countFindings(r)).toEqual({ critical: 1, warning: 1, suggestion: 1 });
  });
});
