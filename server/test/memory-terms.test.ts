// Covers:
// - identifiers are split into lower-case terms: camelCase, PascalCase acronyms, snake_case, kebab-case, paths
// - short terms and stopwords are dropped
// - an alphanumeric token longer than MAX_TERM_TOKEN_LENGTH is dropped whole (hashes, base64 blobs)
// - term extraction is linear: a 300K-char single line of attacker-controlled diff text returns quickly
import { describe, it, expect } from 'vitest';
import { extractTerms } from '../src/modules/memory/domain/terms.js';
import { MAX_TERM_TOKEN_LENGTH } from '../src/modules/memory/constants.js';

/** Generous bound for a linear pass over 300K chars on a loaded machine; the quadratic version took ~37 s. */
const LINEAR_BUDGET_MS = 200;

const elapsedMs = (fn: () => void): number => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

describe('extractTerms', () => {
  it('splits identifiers into lower-case terms and drops short words and stopwords', () => {
    const terms = extractTerms('retryPayment HTTPServer parseJSONBody v2Api snake_case_name kebab-case src/billing/invoice.ts the of');
    // contract: camelCase, acronym boundaries, digit→upper, snake, kebab and path parts become terms
    expect([...terms].sort()).toEqual(
      ['api', 'billing', 'body', 'case', 'http', 'invoice', 'json', 'kebab', 'name', 'parse', 'payment', 'retry', 'server', 'snake'].sort(),
    );
  });

  it('drops an alphanumeric token longer than the cap but keeps one at the cap', () => {
    const atCap = 'q'.repeat(MAX_TERM_TOKEN_LENGTH);
    const overCap = 'z'.repeat(MAX_TERM_TOKEN_LENGTH + 1);
    const terms = extractTerms(`${atCap} ${overCap} invoice`);
    // contract: a token of exactly the cap is a term; a longer one (a hash, a blob) is ignored whole
    expect(terms.has(atCap)).toBe(true);
    expect(terms.has(overCap)).toBe(false);
    expect(terms.has('invoice')).toBe(true);
  });

  it('extracts terms from a 300K-char single line in linear time', () => {
    const upper = 'A'.repeat(300_000);
    const mixed = 'Ab_'.repeat(100_000);
    // contract: attacker-controlled diff text cannot stall the event loop (quadratic backtracking)
    expect(elapsedMs(() => extractTerms(upper))).toBeLessThan(LINEAR_BUDGET_MS);
    expect(elapsedMs(() => extractTerms(mixed))).toBeLessThan(LINEAR_BUDGET_MS);
  });
});
