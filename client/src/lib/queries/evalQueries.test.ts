import { describe, expect, it } from "vitest";
import type { Query } from "@tanstack/react-query";
import type { EvalDashboard, EvalRunList, EvalRunSummary } from "@devdigest/shared";
import { EVAL_POLL_MS, evalQueries } from "./evalQueries";

const runs = (...statuses: EvalRunSummary["status"][]): EvalRunList => ({
  runs: statuses.map((status) => ({ status }) as EvalRunSummary),
  callout: null,
});

/** The factory's refetchInterval only reads `query.state.data`. */
function interval(fn: unknown, data: unknown) {
  return (fn as (q: Query) => number | false)({ state: { data } } as unknown as Query);
}

describe("evalQueries polling", () => {
  it("polls runs every 2 s while a run is running and stops when none is", () => {
    const fn = evalQueries.runs("a1").refetchInterval;
    expect(EVAL_POLL_MS).toBe(2000);
    expect(interval(fn, runs("running", "completed"))).toBe(EVAL_POLL_MS);
    expect(interval(fn, runs("completed", "failed"))).toBe(false);
    expect(interval(fn, undefined)).toBe(false);
  });

  it("polls the dashboard while any latest or recent run is running", () => {
    const fn = evalQueries.dashboard().refetchInterval;
    const dash = (status: EvalRunSummary["status"]) =>
      ({
        agents: [{ latest: { status } }],
        recent_runs: [],
      }) as unknown as EvalDashboard;
    expect(interval(fn, dash("running"))).toBe(EVAL_POLL_MS);
    expect(interval(fn, dash("completed"))).toBe(false);
  });

  it("keys cases by the latest finished run id", () => {
    expect(evalQueries.cases("a1", null).queryKey).toEqual([...evalQueries.casesAll("a1"), "none"]);
    expect(evalQueries.cases("a1", "r9").queryKey).toEqual([...evalQueries.casesAll("a1"), "r9"]);
  });
});
