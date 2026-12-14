import { ApiError } from "../../../../../../../lib/api";

/** Reasons the server answers with (messages/en/eval.json `preview.reason.*`). */
export const KNOWN_REASONS = [
  "untriaged",
  "no_producing_agent",
  "no_diff",
  "fragment_too_large",
  "case_limit",
  "confirmation_required",
  "invalid_expectation",
  "case_exists",
] as const;
export type KnownReason = (typeof KNOWN_REASONS)[number];

export type CaseError = {
  reason: KnownReason | null;
  message: string;
  field: string | null;
  existingCaseId: string | null;
};

function detailString(details: unknown, key: string): string | null {
  if (details && typeof details === "object" && key in details) {
    const v = (details as Record<string, unknown>)[key];
    return typeof v === "string" ? v : null;
  }
  return null;
}

/** Shape an API failure for inline display. */
export function toCaseError(error: unknown): CaseError {
  if (error instanceof ApiError) {
    const reason = KNOWN_REASONS.find((r) => r === error.code) ?? null;
    return {
      reason,
      message: error.message,
      field: detailString(error.details, "field"),
      existingCaseId: detailString(error.details, "existing_case_id"),
    };
  }
  return { reason: null, message: error instanceof Error ? error.message : "", field: null, existingCaseId: null };
}
