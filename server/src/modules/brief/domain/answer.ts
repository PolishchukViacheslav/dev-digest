import { z } from 'zod';
import { RiskSeverity } from '@devdigest/shared';

/** Caps applied after the model answered (the answer schema itself stays lenient). */
export const MAX_RISKS = 6;
export const MAX_FOCUS = 8;
export const SUMMARY_MAX_CHARS = 600;
export const TITLE_MAX_CHARS = 120;
export const EXPLANATION_MAX_CHARS = 600;
export const REASON_MAX_CHARS = 200;
/** New-side ranges kept per file: the prompt shows them and focus validation uses the same set. */
export const MAX_RANGES_PER_FILE = 15;

/** Structured output schema of the brief call (schemaName `PrBriefAnswer`). Lenient on counts and lengths. */
export const BriefAnswer = z.object({
  summary: z
    .string()
    .min(1)
    .describe('2–3 sentences: what this PR does and why a reviewer should care. Only facts from the inputs.'),
  risks: z
    .array(
      z.object({
        kind: z.string().describe('Short category, e.g. "security", "data-loss", "api-break", "performance".'),
        title: z.string().describe('One short line naming the risk.'),
        explanation: z.string().describe('1–3 sentences: why this is risky, grounded in the inputs.'),
        severity: RiskSeverity.describe('high | medium | low'),
        file_refs: z
          .array(z.string())
          .describe('Listed file paths this risk concerns, optionally with ":line" or ":start-end".'),
      }),
    )
    .describe('0–6 risks, most severe first; [] if none are evident.'),
  review_focus: z
    .array(
      z.object({
        file: z.string().describe('A listed changed file path (no line suffix).'),
        line: z.number().int().describe('A new-side line inside a listed range, or a listed caller line.'),
        reason: z.string().describe('One short sentence: why to look here first.'),
      }),
    )
    .describe('0–8 places to look at first.'),
});
export type BriefAnswer = z.infer<typeof BriefAnswer>;
