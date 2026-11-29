import { z } from 'zod';
import { Intent } from './brief.js';
import { Provider } from './knowledge.js';

/**
 * PR Intent layer: the structured intent a cheap classifier model derives for a
 * PR before review (GET/POST /pulls/:id/intent), stored per PR with the head
 * SHA it was derived at. `intent` (from `Intent`) is the summary.
 */

export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentSourceKind = z.enum(['pr_title', 'pr_body', 'issue', 'spec', 'file_outline']);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

export const IntentSourceStatus = z.enum(['used', 'truncated', 'empty', 'unreachable', 'skipped']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

export const IntentSource = z.object({
  kind: IntentSourceKind,
  /** 'title' | 'description' | '#123' | 'o/r#4' | 'docs/plans/x.md' | 'https://host/path' (no query) | '12 files · 30 hunks' */
  ref: z.string(),
  status: IntentSourceStatus,
  /** Reason for a non-'used' status (e.g. 'timed out', 'truncated to 6000 chars'); never content. */
  detail: z.string().nullish(),
  /** Chars contributed to the classifier prompt (0 if not used). */
  chars: z.number().int().nonnegative(),
});
export type IntentSource = z.infer<typeof IntentSource>;

export const PrIntent = Intent.extend({
  confidence: IntentConfidence,
  missing_context: z.array(z.string()),
  sources: z.array(IntentSource),
  head_sha: z.string().nullable(),
  provider: Provider.nullable(),
  model: z.string().nullable(),
  /** ISO timestamp. */
  derived_at: z.string(),
});
export type PrIntent = z.infer<typeof PrIntent>;

export const PrIntentState = z.object({
  pr_id: z.string(),
  current_head_sha: z.string(),
  /** record != null && record.head_sha !== current_head_sha */
  stale: z.boolean(),
  /** null → never derived (empty state). */
  record: PrIntent.nullable(),
});
export type PrIntentState = z.infer<typeof PrIntentState>;
