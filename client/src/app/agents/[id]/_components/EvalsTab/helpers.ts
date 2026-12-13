import type { EvalCaseSummary } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { RUN_ERROR_BY_STATUS } from "./constants";

/** "N/M passing" counts only cases that have a last result. */
export function passingCounts(cases: EvalCaseSummary[]): { passed: number; total: number } {
  const scored = cases.filter((c) => c.last_result);
  return { passed: scored.filter((c) => c.last_result?.status === "passed").length, total: scored.length };
}

/** Maps a failed start-run call to its `evalsTab.runError` key. */
export function runErrorKey(error: unknown): "running" | "no_cases" | "config_error" | "generic" {
  if (error instanceof ApiError && error.status in RUN_ERROR_BY_STATUS) {
    return RUN_ERROR_BY_STATUS[error.status as keyof typeof RUN_ERROR_BY_STATUS];
  }
  return "generic";
}
