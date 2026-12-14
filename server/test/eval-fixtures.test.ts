import { describe, it, expect } from 'vitest';
import { EvalExpectation, EvalFrozenInput } from '@devdigest/shared';
import { SECURITY_EVAL_FIXTURES } from '../src/db/seed-eval-fixtures.js';
import { validateExpectationAgainstInput } from '../src/modules/eval/domain/expectation.js';

describe('curated Security Reviewer set', () => {
  it('has >= 8 cases, >= 4 of each type, each valid per EP-AC5 (EP-AC6)', () => {
    const f = SECURITY_EVAL_FIXTURES;
    expect(f.length).toBeGreaterThanOrEqual(8);
    expect(f.filter((c) => c.expectation.type === 'must_find').length).toBeGreaterThanOrEqual(4);
    expect(f.filter((c) => c.expectation.type === 'must_not_flag').length).toBeGreaterThanOrEqual(4);
    expect(new Set(f.map((c) => c.id)).size).toBe(f.length);
    for (const c of f) {
      expect(EvalExpectation.safeParse(c.expectation).success, c.name).toBe(true);
      expect(EvalFrozenInput.safeParse(c.input).success, c.name).toBe(true);
      expect(validateExpectationAgainstInput(c.expectation, c.input), c.name).toEqual({ ok: true });
    }
  });

  it('no PR description or diff comment names its planted defect', () => {
    const banned =
      /sql injection|injection|traversal|ssrf|forgery|hard-?coded|secret|vulnerab|unsafe|insecure|open redirect|planted|defect|bug/i;
    for (const c of SECURITY_EVAL_FIXTURES) {
      expect(c.input.pr.title, c.name).not.toMatch(banned);
      expect(c.input.pr.description, c.name).not.toMatch(banned);
      const comments = c.input.diff
        .split('\n')
        .filter((l) => /^\+\s*(\/\/|\/\*|\*|#)/.test(l));
      for (const l of comments) expect(l, c.name).not.toMatch(banned);
    }
  });
});
