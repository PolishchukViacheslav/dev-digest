/**
 * Intent layer limits and classifier settings. Every cap here exists so an
 * author-controlled PR body can't blow the classifier's token budget or make
 * the server fetch an unbounded number of documents.
 */

// ---- Reference resolution (classifier inputs) ----
export const MAX_ISSUE_REFS = 3;
export const MAX_SPEC_REFS = 4;
/** Refs beyond the caps are listed as `skipped` — at most this many. */
export const MAX_SKIPPED_REFS = 5;
/** Per external source (issue / spec / URL). */
export const MAX_SOURCE_CHARS = 6000;
/** All external sources together. */
export const MAX_TOTAL_SOURCE_CHARS = 15000;
/** Same cap the review prompt applies to the PR body. */
export const PR_BODY_MAX_CHARS = 4000;
/** Untrusted text is cut to these sizes BEFORE any regex runs on it (security review:
 *  quadratic-time patterns on a 512 KB page or a huge PR body froze the event loop). */
export const MAX_HTML_INPUT_CHARS = 60_000;
export const MAX_BODY_FOR_REFS_CHARS = 20_000;

// ---- Changed-files outline (paths + hunk headers only — never diff bodies) ----
export const MAX_OUTLINE_FILES = 150;
export const MAX_HUNKS_PER_FILE = 15;
export const MAX_HUNK_HEADER_CHARS = 160;

// ---- Plan/spec detection ----
export const SPEC_DIRS = ['docs', 'specs', 'plans', 'rfcs', 'adr', 'design'] as const;
export const SPEC_EXTS = ['.md', '.mdx', '.markdown', '.txt', '.rst', '.adoc'] as const;

// ---- Classifier call ----
export const CLASSIFIER = {
  temperature: 0,
  // The JSON answer is ~200 tokens, but flash models like deepseek-v4-flash reason first
  // and those tokens count toward max_tokens: at 800 a ~7k-token prompt left the JSON cut
  // off and every attempt failed schema validation. 4000 leaves room for the reasoning.
  maxTokens: 4000,
  timeoutMs: 30000,
  maxRetries: 1,
  schemaName: 'IntentClassification',
} as const;

// ---- Classifier output caps (normalizeClassification) ----
export const MAX_SCOPE_ITEMS = 6;
export const MAX_MISSING_ITEMS = 8;
export const MAX_ITEM_CHARS = 200;
export const MAX_SUMMARY_CHARS = 600;
