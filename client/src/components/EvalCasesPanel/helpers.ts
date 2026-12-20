import type { EvalCaseSummary } from "@devdigest/shared";

/** "N / M passing": M = every case of the owner, N = cases whose last outcome passed. */
export function passingCounts(cases: EvalCaseSummary[]): { passed: number; total: number } {
  return { passed: cases.filter((c) => c.last_result?.status === "passed").length, total: cases.length };
}
