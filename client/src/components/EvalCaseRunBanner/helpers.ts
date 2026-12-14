import type {
  EvalCaseLastResult,
  EvalCaseRun,
  EvalCaseStatus,
  EvalErrorReason,
  EvalExpectation,
} from "@devdigest/shared";

/** One case outcome as the banner shows it, from a fresh run or from a saved case's last result. */
export type CaseOutcome = {
  status: EvalCaseStatus;
  error: EvalErrorReason | null;
  expectation: Pick<EvalExpectation, "type" | "file" | "start_line" | "end_line">;
  /** Kept findings at the expected location. */
  got: number;
  durationMs: number;
  costUsd: number | null;
};

/** What the banner shows: a run in flight, a failed call, or an outcome. */
export type EvalCaseRunView =
  | { state: "running" }
  | { state: "error"; error: unknown }
  | { state: "result"; outcome: CaseOutcome };

export function outcomeFromRun(run: EvalCaseRun): CaseOutcome {
  const r = run.result;
  return {
    status: r.status,
    error: r.error,
    expectation: r.expectation,
    got: r.findings.filter((f) => f.matches).length,
    durationMs: r.duration_ms,
    costUsd: r.cost_usd,
  };
}

export function outcomeFromLastResult(
  last: EvalCaseLastResult,
  expectation: CaseOutcome["expectation"],
): CaseOutcome {
  return {
    status: last.status,
    error: last.error,
    expectation,
    got: last.matches,
    durationMs: last.duration_ms,
    costUsd: last.cost_usd,
  };
}
