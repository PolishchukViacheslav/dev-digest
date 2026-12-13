import type { EvalExpectation } from "@devdigest/shared";
import { ApiError } from "../../../../../../../lib/api";

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Does the 1-based new-file range [start, end] contain a line the diff adds? The frozen diff holds one file. */
export function touchesAddedLine(diff: string, file: string, start: number, end: number): boolean {
  void file; // the frozen input is a single-file fragment
  let newLine = 0;
  let inHunk = false;
  for (const line of diff.split("\n")) {
    const header = HUNK_HEADER.exec(line);
    if (header) {
      newLine = Number(header[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk || line.startsWith("\\")) continue;
    if (line.startsWith("+")) {
      if (newLine >= start && newLine <= end) return true;
      newLine += 1;
    } else if (line.startsWith("-")) {
      continue;
    } else {
      newLine += 1;
    }
  }
  return false;
}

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

export function rangeOf(e: EvalExpectation | null) {
  return e ? { file: e.file, start: e.start_line, end: e.end_line } : null;
}
