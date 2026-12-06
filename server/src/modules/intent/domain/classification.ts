import { z } from 'zod';
import { IntentConfidence, type IntentSource } from '@devdigest/shared';
import { MAX_ITEM_CHARS, MAX_MISSING_ITEMS, MAX_SCOPE_ITEMS, MAX_SUMMARY_CHARS } from '../constants.js';

/** Structured output schema of the intent classifier call (schemaName `IntentClassification`). */
export const IntentClassification = z.object({
  intent: z.string().describe('1–2 sentences: what this PR changes and why (the problem it solves).'),
  in_scope: z
    .array(z.string())
    .describe('1–6 short items: concrete areas/behaviours this PR intends to change.'),
  out_of_scope: z
    .array(z.string())
    .describe(
      '0–6 short items: adjacent areas a reviewer should NOT ask to change in this PR; [] if none are clear.',
    ),
  confidence: IntentConfidence.describe('high | medium | low — follow the rules in the system prompt.'),
  missing_context: z
    .array(z.string())
    .describe('Context that was needed but empty or unavailable; [] if none.'),
});
export type IntentClassification = z.infer<typeof IntentClassification>;

const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function cleanItems(items: string[], maxItems: number): string[] {
  return items
    .map((i) => i.replace(/\s+/g, ' ').trim())
    .filter((i) => i.length > 0)
    .slice(0, maxItems)
    .map((i) => clip(i, MAX_ITEM_CHARS));
}

/** Trim, drop empty items, cap lengths and counts. Throws when the summary is empty. */
export function normalizeClassification(c: IntentClassification): IntentClassification {
  const summary = c.intent.replace(/\s+/g, ' ').trim();
  if (!summary) throw new Error('classifier returned an empty summary');
  return {
    intent: clip(summary, MAX_SUMMARY_CHARS),
    in_scope: cleanItems(c.in_scope, MAX_SCOPE_ITEMS),
    out_of_scope: cleanItems(c.out_of_scope, MAX_SCOPE_ITEMS),
    confidence: c.confidence,
    missing_context: cleanItems(c.missing_context, MAX_MISSING_ITEMS),
  };
}

const RANK: Record<IntentConfidence, number> = { low: 0, medium: 1, high: 2 };

/**
 * Deterministic confidence ceiling over the model's own rating: no description
 * and no issue/spec → `low`; any unreachable/skipped reference → at most `medium`.
 */
export function finalizeConfidence(
  model: IntentConfidence,
  facts: { hasBody: boolean; usedProseSources: number; unreachableOrSkipped: number },
): IntentConfidence {
  if (!facts.hasBody && facts.usedProseSources === 0) return 'low';
  if (facts.unreachableOrSkipped > 0) return RANK[model] > RANK.medium ? 'medium' : model;
  return model;
}

function sourceLabel(s: IntentSource): string {
  if (s.kind === 'pr_body') return 'PR description';
  if (s.kind === 'pr_title') return 'PR title';
  if (s.kind === 'file_outline') return 'Changed-files outline';
  return s.ref;
}

/** Deterministic missing-context lines derived from source statuses (never from contents). */
export function deriveMissingContext(sources: IntentSource[]): string[] {
  const lines: string[] = [];
  for (const s of sources) {
    if (s.kind === 'pr_body' && s.status === 'empty') {
      lines.push('PR description is empty — intent inferred from title, file names and hunk headers');
    } else if ((s.kind === 'issue' || s.kind === 'spec') && (s.status === 'unreachable' || s.status === 'skipped')) {
      lines.push(`${s.kind === 'issue' ? 'Issue' : 'Plan/spec'} ${s.ref} could not be fetched (${s.detail ?? s.status})`);
    } else if (s.status === 'truncated') {
      lines.push(
        s.kind === 'file_outline'
          ? `${sourceLabel(s)} was truncated (${s.detail ?? 'over the outline limits'})`
          : `${sourceLabel(s)} was truncated to ${s.chars} chars`,
      );
    }
  }
  return lines;
}

/** Deterministic lines first, then the model's; deduped case-insensitively and capped. */
export function mergeMissing(deterministic: string[], model: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of [...deterministic, ...model]) {
    const key = line.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(line.trim());
    if (out.length >= MAX_MISSING_ITEMS) break;
  }
  return out;
}
