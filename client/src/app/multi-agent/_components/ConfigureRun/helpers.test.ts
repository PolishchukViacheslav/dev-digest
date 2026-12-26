import { describe, expect, it } from "vitest";
import type { Agent, AgentEstimate, PrMeta } from "@devdigest/shared";
import { estimateLine, reviewablePrs, runLabel, selectedAgentIds } from "./helpers";

const est = (
  agent_id: string,
  ms: number | null,
  cost: number | null,
  sample_runs: number,
): AgentEstimate => ({
  agent_id,
  avg_duration_ms: ms,
  avg_cost_usd: cost,
  sample_runs,
});

const pr = (number: number, status: PrMeta["status"], id: string | null = `pr${number}`): PrMeta => ({
  id,
  number,
  title: `PR ${number}`,
  author: "a",
  branch: "b",
  base: "main",
  head_sha: "x",
  additions: 1,
  deletions: 0,
  files_count: 1,
  status,
});

const agent = (id: string): Agent => ({ id, name: id, description: "", enabled: true }) as unknown as Agent;

describe("estimateLine", () => {
  it("takes the max time and the summed cost of the selected agents with history, leaving out the ones without", () => {
    const estimates = [
      est("a", 8200, 0.06, 4),
      est("b", 3000, 0.14, 10),
      est("c", null, null, 0),
      est("d", 99000, 9, 5),
    ];
    // Expect: "d" is not selected, "c" has no history → only a and b count: max 8200 ms, cost 0.06 + 0.14.
    const line = estimateLine(["a", "b", "c"], estimates);
    expect(line?.maxDurationMs).toBe(8200);
    expect(line?.costUsd).toBeCloseTo(0.2, 10);
  });

  it("keeps the cost unknown when no selected agent has a recorded cost, and returns null without any history", () => {
    // Expect: time known, cost null (never counted as $0).
    expect(estimateLine(["a"], [est("a", 5000, null, 2)])).toEqual({ maxDurationMs: 5000, costUsd: null });
    // Expect: no agent with history → no estimate at all.
    expect(estimateLine(["c"], [est("c", null, null, 0)])).toBeNull();
    expect(estimateLine(["a"], undefined)).toBeNull();
  });
});

describe("reviewablePrs", () => {
  it("hides stale, closed and merged PRs and PRs without a stored id, newest number first", () => {
    const list = [
      pr(3, "open"),
      pr(9, "needs_review"),
      pr(5, "stale"),
      pr(6, "closed"),
      pr(7, "merged"),
      pr(8, "reviewed", null),
      pr(4, "reviewed"),
    ];
    // Expect: 9, 4, 3 — descending by number.
    expect(reviewablePrs(list).map((p) => p.number)).toEqual([9, 4, 3]);
  });
});

describe("runLabel and selectedAgentIds", () => {
  it("labels the run button by the number selected", () => {
    expect(runLabel(0)).toEqual({ key: "select" });
    expect(runLabel(1)).toEqual({ key: "one" });
    expect(runLabel(4)).toEqual({ key: "many", count: 4 });
  });

  it("selects the hand-picked agents, else the URL's, else every enabled agent", () => {
    const enabled = [agent("a"), agent("b"), agent("c")];
    expect(selectedAgentIds(enabled, new Set(["b"]), ["a"])).toEqual(["b"]);
    expect(selectedAgentIds(enabled, null, ["c", "gone"])).toEqual(["c"]);
    expect(selectedAgentIds(enabled, null, [])).toEqual(["a", "b", "c"]);
    // Expect: an explicit empty pick stays empty ("Clear all").
    expect(selectedAgentIds(enabled, new Set(), ["a"])).toEqual([]);
  });
});
