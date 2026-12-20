/**
 * Maps a failed eval API call (case save, Run case, Run all evals) to an `eval.errors.*` message key plus
 * its values. Pure: the component renders `t(\`errors.${key}\`, { field, message })`.
 */
import { ApiError } from "./api";

export const EVAL_ERROR_KEYS = [
  "invalid_expectation",
  "invalid_expectation_at",
  "invalid_input",
  "invalid_input_at",
  "input_frozen",
  "no_agent",
  "case_limit",
  "no_cases",
  "not_found",
  "run_in_progress",
  "busy",
  "rate_limited",
  "config_error",
  "generic",
] as const;
export type EvalErrorKey = (typeof EVAL_ERROR_KEYS)[number];

export type EvalErrorText = { key: EvalErrorKey; field: string; message: string };

/** API codes whose message key is the code itself. */
const DIRECT_CODES = ["input_frozen", "no_agent", "case_limit", "no_cases", "run_in_progress", "config_error"] as const;

function detailField(details: unknown): string {
  if (details && typeof details === "object" && "field" in details) {
    const v = (details as { field?: unknown }).field;
    return typeof v === "string" ? v : "";
  }
  return "";
}

export function evalErrorText(error: unknown): EvalErrorText {
  if (!(error instanceof ApiError)) {
    return { key: "generic", field: "", message: error instanceof Error ? error.message : "" };
  }
  const field = detailField(error.details);
  const base = { field, message: error.message };
  if (error.code === "invalid_expectation" || error.code === "invalid_input") {
    return { key: field ? `${error.code}_at` : error.code, ...base };
  }
  const direct = DIRECT_CODES.find((code) => code === error.code);
  if (direct) return { key: direct, ...base };
  if (error.status === 404) return { key: "not_found", ...base };
  if (error.status === 409) return { key: "run_in_progress", ...base };
  if (error.status === 429) return { key: error.code === "case_run_busy" ? "busy" : "rate_limited", ...base };
  return { key: "generic", ...base };
}
