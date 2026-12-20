import { MIN_TERM_LENGTH } from '../constants.js';

/** Words that carry no meaning for relevance: English function words and ubiquitous code keywords. */
export const STOPWORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'for', 'with', 'not', 'this', 'that', 'from', 'are', 'was', 'can', 'may', 'has', 'have', 'its',
  'but', 'all', 'any', 'you', 'your', 'our', 'out', 'use', 'used', 'using', 'when', 'then', 'else', 'should',
  'must', 'will', 'would', 'could', 'into', 'over', 'than', 'each', 'only', 'also', 'more', 'most', 'some',
  'const', 'let', 'var', 'function', 'return', 'import', 'export', 'default', 'class', 'new', 'true', 'false',
  'null', 'undefined', 'async', 'await', 'type', 'interface', 'string', 'number', 'boolean', 'void', 'src',
  'index', 'test', 'tests', 'spec', 'file', 'files', 'value', 'values', 'data',
]);

/**
 * Splits text into lower-case identifier terms: camelCase, snake_case, kebab-case and
 * `/ . -` separated parts; terms shorter than MIN_TERM_LENGTH and stopwords are dropped.
 */
export function extractTerms(text: string): Set<string> {
  const spaced = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  const terms = new Set<string>();
  for (const raw of spaced.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length >= MIN_TERM_LENGTH && !STOPWORDS.has(raw)) terms.add(raw);
  }
  return terms;
}
