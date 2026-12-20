import { MAX_TERM_TOKEN_LENGTH, MIN_TERM_LENGTH } from '../constants.js';

/** Words that carry no meaning for relevance: English function words and ubiquitous code keywords. */
export const STOPWORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'for', 'with', 'not', 'this', 'that', 'from', 'are', 'was', 'can', 'may', 'has', 'have', 'its',
  'but', 'all', 'any', 'you', 'your', 'our', 'out', 'use', 'used', 'using', 'when', 'then', 'else', 'should',
  'must', 'will', 'would', 'could', 'into', 'over', 'than', 'each', 'only', 'also', 'more', 'most', 'some',
  'const', 'let', 'var', 'function', 'return', 'import', 'export', 'default', 'class', 'new', 'true', 'false',
  'null', 'undefined', 'async', 'await', 'type', 'interface', 'string', 'number', 'boolean', 'void', 'src',
  'index', 'test', 'tests', 'spec', 'file', 'files', 'value', 'values', 'data',
]);

/** Maximal runs of letters and digits; the separators (`_ - / .`, spaces, punctuation) fall between them. */
const ALNUM_RUN = /[\p{L}\p{N}]+/gu;
/** Re-split after lower-casing: a few letters lower-case into a letter plus a combining mark (`İ` → `i̇`). */
const NON_ALNUM = /[^\p{L}\p{N}]+/u;

const isUpper = (c: number): boolean => c >= 65 && c <= 90; // A-Z
const isLowerOrDigit = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 48 && c <= 57); // a-z 0-9
const isLower = (c: number): boolean => c >= 97 && c <= 122;

/**
 * camelCase boundaries of one alphanumeric token in a single linear pass (no regex backtracking):
 * before an upper-case letter that follows a lower-case letter or digit (`retryPayment`, `v2Api`), and
 * before the last capital of an acronym that is followed by a lower-case letter (`HTTPServer` → HTTP Server).
 */
function camelParts(token: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 1; i < token.length; i += 1) {
    const prev = token.charCodeAt(i - 1);
    const cur = token.charCodeAt(i);
    const wordStart = isLowerOrDigit(prev) && isUpper(cur);
    const acronymEnd = isUpper(prev) && isUpper(cur) && i + 1 < token.length && isLower(token.charCodeAt(i + 1));
    if (wordStart || acronymEnd) {
      parts.push(token.slice(start, i));
      start = i;
    }
  }
  parts.push(token.slice(start));
  return parts;
}

/**
 * Splits text into lower-case identifier terms: camelCase, snake_case, kebab-case and
 * `/ . -` separated parts; terms shorter than MIN_TERM_LENGTH and stopwords are dropped.
 *
 * Linear in the text length — it runs on attacker-controlled diff text (up to MAX_DIFF_SCAN_CHARS):
 * the text is split on non-alphanumerics first, alphanumeric runs longer than MAX_TERM_TOKEN_LENGTH
 * are dropped whole, and camelCase is split per run by a single pass.
 */
export function extractTerms(text: string): Set<string> {
  const terms = new Set<string>();
  for (const [token] of text.matchAll(ALNUM_RUN)) {
    if (token.length > MAX_TERM_TOKEN_LENGTH) continue;
    for (const part of camelParts(token)) {
      for (const raw of part.toLowerCase().split(NON_ALNUM)) {
        if (raw.length >= MIN_TERM_LENGTH && !STOPWORDS.has(raw)) terms.add(raw);
      }
    }
  }
  return terms;
}
