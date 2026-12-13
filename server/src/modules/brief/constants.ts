/**
 * PR Brief limits. Every cap exists so author-controlled text (PR body, documents,
 * file lists) cannot blow the model's input budget.
 */

/** First-attempt model input budget, in estimated tokens (⌈chars ÷ 4⌉ over every message). */
export const BUDGET_TOKENS = 8000;
/** Defined in the domain (domain/ranges.ts); re-exported here for callers of the limits module. */
export { MAX_RANGES_PER_FILE } from './domain/ranges.js';
/** Known PR files (the refresh stores at most this many). */
export const MAX_FILES = 100;
/** Same convention as the intent module's PR body cap. */
export const DESCRIPTION_MAX = 4000;
export const MAX_ISSUES = 3;
/** Per attached document. */
export const DOC_MAX_CHARS = 6000;

/**
 * Structured completion settings. `maxTokens` is generous on purpose: reasoning models
 * spend output tokens on thinking before the JSON (server/INSIGHTS.md, 2026-11-30).
 */
export const BRIEF_CALL = {
  temperature: 0,
  maxTokens: 4000,
  timeoutMs: 60_000,
  maxRetries: 1,
  schemaName: 'PrBriefAnswer',
} as const;
